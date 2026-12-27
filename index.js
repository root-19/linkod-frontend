/**
 * @format
 * Entry point of the application. Registers the root <App /> component
 * with the React Native runtime under the name declared in app.json.
 */

import {AppRegistry} from 'react-native';
import App from './App';
import {name as appName} from './app.json';

AppRegistry.registerComponent(appName, () => App);
