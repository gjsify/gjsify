// The members widgets built in code are written with, installed on the element classes once, when
// the package is imported.

import { installBreakpoints } from './breakpoint.js';
import { installContainers } from './containers.js';
import { installDialogs } from './dialogs.js';
import { installEditable } from './editable.js';
import { installWidgetMembers } from './widget.js';

installWidgetMembers();
installContainers();
installDialogs();
installEditable();
installBreakpoints();
