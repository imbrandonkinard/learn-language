import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

export function openNupepaUrl(url: string) {
  if (Platform.OS === 'web') {
    void Linking.openURL(url);
    return;
  }
  void WebBrowser.openBrowserAsync(url);
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
