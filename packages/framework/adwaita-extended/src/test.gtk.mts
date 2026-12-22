// @gjsify/adwaita-extended — the widget suites: GJS with a GTK runtime, only the chat entry needs a display.

import { run } from '@gjsify/unit';

import boardCardSuite from './board-card.spec.js';
import boardColumnSuite from './board-column.spec.js';
import boardSignalsSuite from './board-signals.spec.js';
import chatEntrySuite from './chat-entry.spec.js';
import composerBarSuite from './composer-bar.spec.js';
import sourceListSuite from './source-list.spec.js';
import timeGridSuite from './time-grid.spec.js';

run({
    boardCardSuite,
    boardColumnSuite,
    boardSignalsSuite,
    chatEntrySuite,
    composerBarSuite,
    sourceListSuite,
    timeGridSuite,
});
