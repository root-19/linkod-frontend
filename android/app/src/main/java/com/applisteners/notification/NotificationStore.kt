package com.applisteners.notification

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * Persistent capture history, owned by the native side so that notifications
 * arriving while the React app is closed are not lost.
 *
 * The listener service writes every captured notification here first; JS reads
 * it back through [NotificationModule.getHistory]. Capped at [MAX_ROWS] -- the
 * oldest rows are pruned on insert.
 *
 * Each row carries a `synced` flag so the JS side can push rows to the backend
 * and mark them done without keeping its own bookkeeping.
 */
class NotificationStore private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    data class Row(
        val id: Long,
        val key: String?,
        val packageName: String,
        val appName: String,
        val title: String,
        val text: String,
        val postTime: Long,
        val synced: Boolean,
    )

    companion object {
        private const val DB_NAME = "captured_notifications.db"
        private const val DB_VERSION = 1
        const val MAX_ROWS = 1000

        private const val TABLE = "notifications"
        private const val COL_ID = "id"
        private const val COL_KEY = "sbn_key"
        private const val COL_PACKAGE = "package_name"
        private const val COL_APP_NAME = "app_name"
        private const val COL_TITLE = "title"
        private const val COL_TEXT = "text"
        private const val COL_POST_TIME = "post_time"
        private const val COL_SYNCED = "synced"

        /** Newest first; id breaks ties between rows posted in the same millisecond. */
        private const val ORDER_NEWEST = "$COL_POST_TIME DESC, $COL_ID DESC"

        @Volatile
        private var instance: NotificationStore? = null

        @JvmStatic
        fun get(context: Context): NotificationStore =
            instance ?: synchronized(this) {
                instance ?: NotificationStore(context).also { instance = it }
            }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE $TABLE (
                $COL_ID INTEGER PRIMARY KEY AUTOINCREMENT,
                $COL_KEY TEXT,
                $COL_PACKAGE TEXT NOT NULL,
                $COL_APP_NAME TEXT NOT NULL,
                $COL_TITLE TEXT NOT NULL DEFAULT '',
                $COL_TEXT TEXT NOT NULL DEFAULT '',
                $COL_POST_TIME INTEGER NOT NULL,
                $COL_SYNCED INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_${TABLE}_post_time ON $TABLE ($COL_POST_TIME)")
        db.execSQL("CREATE INDEX idx_${TABLE}_key ON $TABLE ($COL_KEY)")
        db.execSQL("CREATE INDEX idx_${TABLE}_synced ON $TABLE ($COL_SYNCED)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Version 1 is the first schema; future migrations go here.
    }

    /**
     * True when the most recent row stored for this StatusBarNotification key has
     * the same title and text -- apps re-post unchanged notifications constantly
     * (every onNotificationPosted update), and those must not flood history.
     */
    @Synchronized
    fun isRepeat(key: String, title: String, text: String): Boolean {
        readableDatabase.query(
            TABLE, arrayOf(COL_TITLE, COL_TEXT),
            "$COL_KEY = ?", arrayOf(key),
            null, null, "$COL_ID DESC", "1",
        ).use { c ->
            if (!c.moveToFirst()) return false
            return c.getString(0) == title && c.getString(1) == text
        }
    }

    /** Inserts a row, prunes beyond [MAX_ROWS], and returns the stored row. */
    @Synchronized
    fun insert(
        key: String?,
        packageName: String,
        appName: String,
        title: String,
        text: String,
        postTime: Long,
    ): Row {
        val db = writableDatabase
        val id = db.insertOrThrow(TABLE, null, ContentValues().apply {
            put(COL_KEY, key)
            put(COL_PACKAGE, packageName)
            put(COL_APP_NAME, appName)
            put(COL_TITLE, title)
            put(COL_TEXT, text)
            put(COL_POST_TIME, postTime)
            put(COL_SYNCED, 0)
        })
        prune(db)
        return Row(id, key, packageName, appName, title, text, postTime, false)
    }

    /**
     * One-time import of the history JS used to keep in AsyncStorage. Rows are
     * inserted in the given order (callers pass oldest first so ids ascend with
     * time). Entries already present (same key/package + postTime) are skipped so
     * a retried import cannot duplicate. Returns the number inserted.
     */
    @Synchronized
    fun importRows(rows: List<Row>): Int {
        val db = writableDatabase
        var inserted = 0
        db.beginTransaction()
        try {
            for (row in rows) {
                val exists = db.query(
                    TABLE, arrayOf(COL_ID),
                    "$COL_PACKAGE = ? AND $COL_POST_TIME = ? AND $COL_TITLE = ? AND $COL_TEXT = ?",
                    arrayOf(row.packageName, row.postTime.toString(), row.title, row.text),
                    null, null, null, "1",
                ).use { it.moveToFirst() }
                if (exists) continue
                db.insertOrThrow(TABLE, null, ContentValues().apply {
                    put(COL_KEY, row.key)
                    put(COL_PACKAGE, row.packageName)
                    put(COL_APP_NAME, row.appName)
                    put(COL_TITLE, row.title)
                    put(COL_TEXT, row.text)
                    put(COL_POST_TIME, row.postTime)
                    put(COL_SYNCED, if (row.synced) 1 else 0)
                })
                inserted++
            }
            prune(db)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return inserted
    }

    @Synchronized
    fun query(limit: Int, offset: Int): List<Row> =
        readRows(
            readableDatabase.query(
                TABLE, null, null, null, null, null, ORDER_NEWEST,
                "${offset.coerceAtLeast(0)},${limit.coerceIn(1, MAX_ROWS)}",
            ),
        )

    /** Oldest unsynced rows first, so the backend receives them in capture order. */
    @Synchronized
    fun unsynced(limit: Int): List<Row> =
        readRows(
            readableDatabase.query(
                TABLE, null, "$COL_SYNCED = 0", null, null, null,
                "$COL_POST_TIME ASC, $COL_ID ASC", limit.coerceIn(1, MAX_ROWS).toString(),
            ),
        )

    @Synchronized
    fun count(): Int =
        readableDatabase.rawQuery("SELECT COUNT(*) FROM $TABLE", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }

    @Synchronized
    fun markSynced(ids: List<Long>) {
        if (ids.isEmpty()) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            val values = ContentValues().apply { put(COL_SYNCED, 1) }
            for (id in ids) {
                db.update(TABLE, values, "$COL_ID = ?", arrayOf(id.toString()))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun delete(id: Long): Boolean =
        writableDatabase.delete(TABLE, "$COL_ID = ?", arrayOf(id.toString())) > 0

    @Synchronized
    fun clear() {
        writableDatabase.delete(TABLE, null, null)
    }

    private fun prune(db: SQLiteDatabase) {
        db.execSQL(
            "DELETE FROM $TABLE WHERE $COL_ID NOT IN " +
                "(SELECT $COL_ID FROM $TABLE ORDER BY $ORDER_NEWEST LIMIT $MAX_ROWS)",
        )
    }

    private fun readRows(cursor: Cursor): List<Row> = cursor.use { c ->
        val iId = c.getColumnIndexOrThrow(COL_ID)
        val iKey = c.getColumnIndexOrThrow(COL_KEY)
        val iPackage = c.getColumnIndexOrThrow(COL_PACKAGE)
        val iAppName = c.getColumnIndexOrThrow(COL_APP_NAME)
        val iTitle = c.getColumnIndexOrThrow(COL_TITLE)
        val iText = c.getColumnIndexOrThrow(COL_TEXT)
        val iPostTime = c.getColumnIndexOrThrow(COL_POST_TIME)
        val iSynced = c.getColumnIndexOrThrow(COL_SYNCED)
        val rows = ArrayList<Row>(c.count)
        while (c.moveToNext()) {
            rows.add(
                Row(
                    id = c.getLong(iId),
                    key = if (c.isNull(iKey)) null else c.getString(iKey),
                    packageName = c.getString(iPackage),
                    appName = c.getString(iAppName),
                    title = c.getString(iTitle) ?: "",
                    text = c.getString(iText) ?: "",
                    postTime = c.getLong(iPostTime),
                    synced = c.getInt(iSynced) != 0,
                ),
            )
        }
        rows
    }
}
