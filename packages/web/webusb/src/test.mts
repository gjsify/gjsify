import { run } from '@gjsify/unit';

import testSuiteBackend from './backend.spec.js';
import testSuiteFilter from './filter.spec.js';
import testSuiteRequestType from './request-type.spec.js';
import testSuiteSysfs from './sysfs.spec.js';
import testSuiteUsbDevice from './usb-device.spec.js';

run({
    testSuiteBackend,
    testSuiteFilter,
    testSuiteRequestType,
    testSuiteSysfs,
    testSuiteUsbDevice,
});
