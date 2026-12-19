import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

if (process.platform!=='darwin'||!['--gui','--headless'].includes(process.argv[2]))throw Error('Requires --gui or --headless on macOS');
const hidden=process.argv[2]==='--headless';
const dir=mkdtempSync(join(tmpdir(),'mac-pause-'));
try {
  // Build a test-only indicator with private markers, no system hotkey or actual input.
  let source=readFileSync('backends/macos/confirm.swift','utf8')
    .replace(/^let directory = .*$/m,'let directory = URL(fileURLWithPath:CommandLine.arguments[3])')
    .replace('args.count == 3','args.count == 5')
    .replace(/^    guard RegisterEventHotKey.*$/m,'    exit(11)')
    .replace('let down = escape()','let down = now-launch < 0.2 || lastEscape == -Double.infinity')
    .replace('app.run()',`
DispatchQueue.main.asyncAfter(deadline:.now()+0.55) {
    guard panel.ignoresMouseEvents, prompt?.isVisible == true, paused, !announced else {exit(8)}
    if args[4]=="disconnect" && !disconnected {exit(10)}
    if args[4]=="stop" {actions.stop()}
    decision.resumeControl()
}
DispatchQueue.main.asyncAfter(deadline:.now()+1.0) {
    guard !paused,announced,prompt == nil,!locked() else {exit(9)}
    exit(0)
}
app.run()`)
    .replace('    while let line = readLine() {','    for line in ["test"] {')
    .replace('    DispatchQueue.main.async {\n        if prompt == nil {exit(0)}','    if args[4]=="disconnect" {usleep(250000)} else {sleep(5)}\n    DispatchQueue.main.async {\n        if prompt == nil {exit(0)}');
  if(hidden){
    source=source.replace('panel.orderFrontRegardless()','').replace('p.orderFrontRegardless()','')
      .replace('prompt?.isVisible == true','prompt?.isVisible == false')
      .replace('guard panel.occlusionState.contains(.visible)', 'guard !panel.isVisible');
    assert(!source.includes('orderFront'));
  }
  assert(!source.includes('RegisterEventHotKey') && !source.includes('let down = escape()'));
  assert(!source.includes('fm.homeDirectoryForCurrentUser'));
  const swift=join(dir,'test.swift'),binary=join(dir,'test');
  writeFileSync(swift,source);
  const build=spawnSync('swiftc',[swift,'-o',binary],{encoding:'utf8'});
  assert.equal(build.status,0,build.stderr);
  for(const mode of ['continue','disconnect','stop']){
    const run=spawnSync(binary,['0','0',dir,mode],{encoding:'utf8',timeout:6000});
    assert.equal(run.status,mode==='stop'?42:0,run.stdout+run.stderr);
    assert.equal(existsSync(join(dir,'human-stop')),mode==='stop');
    assert(!existsSync(join(dir,'human-pause')));
    assert.match(run.stdout,/PAUSED/);
    if(mode==='continue')assert.match(run.stdout,/CONTINUED[\s\S]*READY/);
    else assert.doesNotMatch(run.stdout,/READY/);
    console.log('PASS Esc popup',mode);
  }
}finally{ rmSync(dir,{recursive:true,force:true}); }
