// @gjsify/adwaita-extended — the widget suites: GJS with a GTK runtime, no display.

import { run } from '@gjsify/unit';

import boardCardSuite from './board-card.spec.js';
import boardColumnSuite from './board-column.spec.js';
import boardSignalsSuite from './board-signals.spec.js';
import composerBarSuite from './composer-bar.spec.js';
import sourceListSuite from './source-list.spec.js';
import timeGridSuite from './time-grid.spec.js';

run({ boardCardSuite, boardColumnSuite, boardSignalsSuite, composerBarSuite, sourceListSuite, timeGridSuite });
