import { run } from '@gjsify/unit';

import agendaRulesSuite from './agenda-rules.spec.js';
import boardRulesSuite from './board-rules.spec.js';
import calendarFormatSuite from './calendar-format.spec.js';
import chatEntryRulesSuite from './chat-entry-rules.spec.js';
import constructArgsSuite from './construct-args.spec.js';
import dueStateSuite from './due-state.spec.js';
import monthRulesSuite from './month-rules.spec.js';
import priorityMarksSuite from './priority-marks.spec.js';
import sourceNamesSuite from './source-names.spec.js';
import swipeRulesSuite from './swipe-rules.spec.js';
import timeGridRulesSuite from './time-grid-rules.spec.js';

run({
    agendaRulesSuite,
    boardRulesSuite,
    calendarFormatSuite,
    chatEntryRulesSuite,
    constructArgsSuite,
    dueStateSuite,
    monthRulesSuite,
    priorityMarksSuite,
    sourceNamesSuite,
    swipeRulesSuite,
    timeGridRulesSuite,
});
