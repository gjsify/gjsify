import { run } from '@gjsify/unit';

import testSuiteFilter from './filter.spec.js';
import testSuiteSysfs from './sysfs.spec.js';
import testSuiteUsbDevice from './usb-device.spec.js';

run({
    testSuiteFilter,
    testSuiteSysfs,
    testSuiteUsbDevice,
});
