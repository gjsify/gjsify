// libpriel is prebuilt for Linux only; elsewhere the two stories say so instead of failing.

import Adw from 'gi://Adw?version=1';

export function prielUnavailable(): Adw.StatusPage {
    return new Adw.StatusPage({
        iconName: 'dialog-information-symbolic',
        title: 'Priel is not installed',
        description: 'This story needs libpriel, which @gjsify/priel-native ships for Linux.',
        widthRequest: 360,
    });
}
