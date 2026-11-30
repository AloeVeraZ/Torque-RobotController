'use strict';
// Keeps every copy of Torque a test starts away from a real robot on this computer's USB cable. Torque runs ADB from env.ADB
// first (src/robot-link.cjs adbCandidates), and a path that does not exist falls through to the REV Hardware Client's own adb,
// so the stand-in has to be a program that is really there and answers nothing: Windows' where.exe, else false.
// ADB: that path. env(extra): process.env with it and extra. Requiring this also makes every _electron.launch of the
// Playwright the tests use pass it, whatever env the test built, so no launch can miss it.
const fs=require('node:fs'),path=require('node:path');
const ADB=process.platform==='win32'?path.join(process.env.SystemRoot||'C:\\Windows','System32','where.exe'):['/bin/false','/usr/bin/false'].find(f=>fs.existsSync(f))||'/usr/bin/false';
const env=(extra={})=>({...process.env,...extra,ADB});
function guard(playwright){const e=playwright?._electron;if(!e||e.__noRobot)return playwright;const launch=e.launch.bind(e);
  e.launch=(options={})=>launch({...options,env:{...(options.env||process.env),ADB}});e.__noRobot=true;return playwright;}
try{guard(require(process.env.DECK_PLAYWRIGHT||'playwright'));}catch{}
module.exports={ADB,env,guard};
