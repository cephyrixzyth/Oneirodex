const fs = require('node:fs');
const assert = require('node:assert/strict');
const yaml = require('../../node_modules/js-yaml');
const file = '.github/workflows/desktop-build.yml';
const current = yaml.load(fs.readFileSync(file,'utf8'));
assert.equal(current.on.workflow_dispatch.inputs.linux_packaged_smoke_only?.default,false);
assert.deepEqual(current.permissions,{contents:'read'});
assert.deepEqual(current.jobs.release.permissions,{contents:'write'});
assert.deepEqual(current.on.push.branches,['**']);
assert.deepEqual(current.on.push.tags,['v*']);
for (const event of ['push','pull_request']) {
  for (const path of ['clients/desktop/**','frontend/api-client/**','frontend/shared/**',
                      'package.json','package-lock.json',file]) {
    assert(current.on[event].paths.includes(path), event + ' must cover ' + path);
  }
}
for (const job of Object.values(current.jobs)) {
  for (const step of job.steps || []) {
    if (step.uses && !step.uses.startsWith('./')) {
      assert.match(step.uses, /@[a-f0-9]{40}$/, 'Pin external action ' + step.uses);
    }
  }
}
const platforms = current.jobs.build.strategy.matrix.include.map(leg => leg.label + ':' + leg.flavor);
assert.deepEqual(platforms.sort(), ['linux:full','linux:thin','macos:full','macos:thin','windows:full','windows:thin']);
assert.equal(current.jobs.build['runs-on'], '${{ matrix.os }}');
const installerMatrix = {
  linux: ['ubuntu-24.04', 'release', '', ['deb/*.deb', 'appimage/*.AppImage']],
  macos: ['macos-latest', 'universal-apple-darwin/release', '-- --target universal-apple-darwin', ['dmg/*.dmg']],
  windows: ['windows-latest', 'release', '', ['nsis/*.exe']],
};
for (const leg of current.jobs.build.strategy.matrix.include) {
  const [os, target, extraArgs, patterns] = installerMatrix[leg.label];
  assert.deepEqual([leg.os, leg.target_dir, leg.extra_args], [os, target, extraArgs]);
  assert.deepEqual(leg.artifacts.trim().split(/\s+/),
    patterns.map(pattern => `clients/desktop/src-tauri/target/${target}/bundle/${pattern}`));
}
const installerUpload = current.jobs.build.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
assert.equal(installerUpload.with.path, '${{ matrix.artifacts }}');
assert.equal(installerUpload.with['if-no-files-found'], 'error');
const launcherSeed = current.jobs.build.steps.find(step => step.name === 'Stage the verified Linux AppImage launcher');
const installerBuild = current.jobs.build.steps.find(step => step.name === 'Build (unsigned)');
assert.equal(launcherSeed?.if, "matrix.label == 'linux'");
assert.match(launcherSeed.run, /curl --fail\b/);
assert.match(launcherSeed.run, /sha256sum --check --strict[\s\S]+install -m 0755/);
assert(current.jobs.build.steps.indexOf(launcherSeed) < current.jobs.build.steps.indexOf(installerBuild));
const appImageSmoke = current.jobs.build.steps.find(step => step.name === 'Launch Linux AppImage on the package baseline');
assert.equal(appImageSmoke?.if, "matrix.label == 'linux'");
assert.match(appImageSmoke.run, /--appimage-extract-and-run/);
assert.match(appImageSmoke.run, /until xdotool search --onlyvisible[^\n]*; do\s+kill -0 "\$app"\s+sleep /);
assert.doesNotMatch(appImageSmoke.run, /xdotool search --sync/);
assert.match(appImageSmoke.run, /timeout --kill-after=\d+s \d+s/);
assert.match(appImageSmoke.run, /\^\$EXPECTED_WINDOW\$/);
assert.match(appImageSmoke.run, /kill -0 "\$app"/);
assert.match(appImageSmoke.run, /cat "\$APPIMAGE_LOG" >&2\s+exit 1/);
assert(current.jobs.build.steps.indexOf(appImageSmoke) < current.jobs.build.steps.indexOf(installerUpload));
const releaseSteps=current.jobs.release.steps;
assert.deepEqual(releaseSteps.filter(s=>(s.uses||'').startsWith('actions/download-artifact@')).map(s=>s.with.pattern),
  ['oneirodex-full-*','oneirodex-thin-*']);
const uploadedNames=Object.values(current.jobs).flatMap(job=>job.steps||[])
  .filter(s=>(s.uses||'').startsWith('actions/upload-artifact@')).map(s=>String(s.with.name));
assert.deepEqual(uploadedNames.filter(n=>n.includes('matrix.flavor')),['oneirodex-${{ matrix.flavor }}-${{ matrix.label }}']);
assert(uploadedNames.includes('oneirodex-macos-coalition-probe'));
for(const name of uploadedNames.filter(n=>!n.includes('matrix.flavor')))
  assert(!/^oneirodex-(full|thin)-/.test(name),'Diagnostics artifact would be attached to a release: '+name);
const flavors=new Set(current.jobs.build.strategy.matrix.include.map(leg=>leg.flavor));
assert.deepEqual([...flavors].sort(),['full','thin']);
const guardIndex=releaseSteps.findIndex(s=>s.name==='Confirm exactly the eight installers will be attached');
const attachIndex=releaseSteps.findIndex(s=>s.name==='Attach to the release');
assert(guardIndex>0&&guardIndex<attachIndex,'Installer set is confirmed before anything is attached');
const guard = releaseSteps[guardIndex].run;
assert.match(guard, /unexpected="\$\(find installers -type f ! -name '\*\.exe' ! -name '\*\.dmg' ! -name '\*\.deb' ! -name '\*\.AppImage' \| wc -l\)"/);
assert.match(guard, /if \[ "\$count" -ne 8 \] \|\| \[ "\$unexpected" -ne 0 \]; then[\s\S]*?exit 1/);
assert.equal(releaseSteps[attachIndex].with.files, 'installers/**/*');
assert.equal(releaseSteps[attachIndex].with.fail_on_unmatched_files, true);
for (const name of ['package_source_run','package_source_commit','package_archive_digest']) {
  const input = current.on.workflow_dispatch.inputs[name];
  assert.equal(input.type ?? 'string','string');
  assert.equal(input.required,false);
  assert.equal(input.default,'');
}
function selected(job,event,inputs={},tag=false) {
 const github={event_name:event,ref_type:tag?'tag':'branch',ref_name:tag?'v1.1.9':'codex/release-v1.1.9',
  ref:tag?'refs/tags/v1.1.9':'refs/heads/codex/release-v1.1.9',event:{repository:{default_branch:'main'}}};
 const format=(pattern,value)=>pattern.replace('{0}',value);
 return !!Function('github','inputs','format','return ('+current.jobs[job].if+')')(github,inputs,format);
}
const names=['macos-coalition-probe','rust-checks','build','windows-packaged-probe','linux-packaged-probe','release'];
const cases=[
 ['push',{},false,[1,1,1,0,0,0]],['pull_request',{},false,[1,1,1,0,0,0]],
 ['push',{},true,[1,1,1,0,0,1]],['workflow_dispatch',{},false,[1,1,1,0,0,0]],
 ['workflow_dispatch',{probe_only:true},false,[1,0,0,0,0,0]],
 ['workflow_dispatch',{windows_user_fixture_only:true},false,[0,0,0,1,0,0]],
 ['workflow_dispatch',{packaged_smoke_only:true},false,[0,0,0,1,0,0]],
 ...[{}, {packaged_smoke_only:true},{windows_user_fixture_only:true},{probe_only:true},{probe_family:true},
     {release_tag:'v1.1.9'}].map(extra=>['workflow_dispatch',{linux_packaged_smoke_only:true,...extra},false,[0,0,0,0,1,0]])
];
for(const [event,inputs,tag,expected] of cases)
 assert.deepEqual(names.map(name=>Number(selected(name,event,inputs,tag))),expected,JSON.stringify({event,inputs,tag}));
const job=current.jobs['linux-packaged-probe'];
assert.equal(job['runs-on'],'ubuntu-22.04');
assert.deepEqual(job.permissions,{contents:'read',actions:'read'});
assert(job.steps.some(s=>s.run?.includes('test_linux_*.py')));
assert(job.steps.some(s=>s.run?.includes('--version \'=2.1.0\' --locked')));
const run=job.steps.find(s=>s.name==='Install and exercise the pinned Linux package');
assert(run.run.includes('probe_linux_packaged.py --execute --connected'));
assert(!job.steps.some(s=>/tauri build|cargo build/.test(s.run||'')));
assert(job.steps.some(s=>s.run?.includes('npm run build:native-spas')));
assert(job.steps.some(s=>s.with?.['node-version']==='26'));
assert(job.steps.some(s=>s.run?.includes('--require-hashes -r requirements.lock')));
assert(job.steps.some(s=>s.run?.includes('unittest discover -s tests -p test_native_companion_cors.py')));
assert(job.steps.some(s=>s.run?.includes('unittest discover -s tests -p test_native_bearer_denial.py')));
assert.deepEqual(job.services.postgres.ports,['127.0.0.1:5432:5432']);
const linuxPackages=job.steps.find(s=>s.name==='Install native Linux test prerequisites').run;
assert(linuxPackages.includes('native_thunar_version'));
assert(linuxPackages.includes('native_xfconf_version'));
assert(linuxPackages.includes('xdotool xclip xdg-utils x11-utils'));
console.log(JSON.stringify({parsed:true,contexts:cases.length,release_contract_verified:true,immutable_desktop_package:true,real_server_and_provider:true}));
