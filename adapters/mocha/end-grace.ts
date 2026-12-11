/**
 * Milliseconds a test process gets to exit after Mocha's `done` wrote its end
 * record, before the watchdog stops its process group: without `--exit`, open
 * handles such as a server or a timer keep a plain run of Mocha alive after its
 * end. A stop at the end of it keeps every fact of the unit, what its code read
 * and evaluated in it included (`foldLateRecords`), and is no hang.
 */
export const END_GRACE = 1000
