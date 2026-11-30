import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientFixture, aborted, deferred, json } from './helpers/client-fixture.js';

const source = readFileSync(new URL('../public/sign-in/assets/passkeys.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const buffer = text => Uint8Array.from(Buffer.from(text)).buffer;
const b64 = text => Buffer.from(text).toString('base64url');
const credential = register => ({ id:b64('credential'), rawId:buffer('credential'), type:'public-key',
  authenticatorAttachment:'platform', getClientExtensionResults:() => ({}),
  response: { clientDataJSON:buffer('client'), ...(register
    ? { attestationObject:buffer('attestation'), getTransports:() => ['internal'] }
    : { authenticatorData:buffer('auth-data'), signature:buffer('signature'), userHandle:buffer('player') }) } });

const mount = async ({ support=true, handle, prompt, walletLinked=false, platform } = {}) => {
  const calls=[], prompts=[], events=[];
  const ui=clientFixture(async (path, options={}) => {
    const body=options.body ? JSON.parse(options.body) : null;
    calls.push({path,body});
    const custom=await handle?.(path,body,options,calls); if(custom) return custom;
    if(path==='/api/session') return json({ok:true});
    if(!body) return json({playerName:'Saved Explorer',signedIn:false,walletLinked,credentials:[]});
    if(body.action.startsWith('begin-')) return json({challengeId:'test-challenge', options:{challenge:b64('challenge'),
      ...(body.action==='begin-register' ? {user:{id:b64('player'),name:'Geek'}} : {})}});
    if(body.action.startsWith('finish-')) return json({signedIn:true,grant:{token:'single-use-test-grant'}});
    throw new Error('Unexpected request '+body.action);
  }, {btoa,atob,DOMException});
  ui.window.isSecureContext=true;ui.window.PublicKeyCredential=support ? class {} : undefined;
  if (support && platform) ui.window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable=platform;
  ui.context.navigator.credentials={};
  for(const method of ['create','get']) ui.context.navigator.credentials[method]=async options => {
    prompts.push({method,options});return prompt ? prompt(method,options) : credential(method==='create');
  };
  const listeners=new Map();
  ui.document.addEventListener=(type,fn)=>{const l=listeners.get(type)||[];listeners.set(type,[...l,fn]);};
  ui.document.dispatchEvent=event => { events.push(event); for(const fn of listeners.get(event.type)||[])fn(event); };
  const panel=ui.node('[data-passkeys]');
  for(const selector of ['note','list','label','wallet-help','player','device','device-help','login-area','account','player-row','new-title']) panel.append(ui.node(`[data-passkey-${selector}]`));
  for(const selector of ['save','login','verify','logout','wallet-authorize','new-guest']) panel.append(ui.node(`[data-passkey-${selector}]`,'button'));
  ui.run(source);await tick();
  return {...ui,calls,prompts,events};
};

test('first-visit passkey enrollment requires a tap, serializes exact bytes and opens saved-player access',async () => {
  const ui=await mount();assert.equal(ui.prompts.length,0);
  assert.equal(ui.node('[data-passkey-player]').textContent,'Saved Explorer');
  assert.equal(ui.node('[data-passkey-save]').disabled,false);
  ui.node('[data-passkey-label]').value='My phone';
  await ui.node('[data-passkey-save]').emit('click');
  assert.equal(ui.prompts[0].method,'create');
  assert.equal(Buffer.from(ui.prompts[0].options.publicKey.challenge).toString(),'challenge');
  assert.equal(Buffer.from(ui.prompts[0].options.publicKey.user.id).toString(),'player');
  const finish=ui.calls.find(c=>c.body?.action==='finish-register').body;
  assert.equal(finish.response.response.attestationObject,b64('attestation'));
  assert.equal(finish.label,'My phone');assert.ok(ui.events.some(e=>e.type==='geek:passkey-signed-in'));
});

test('no platform provider explains device limits without blocking an external passkey or security key',async () => {
  const ui=await mount({platform:async()=>false});
  assert.match(ui.node('[data-passkey-device]').textContent,/no built-in passkey provider/);
  assert.notEqual(ui.node('[data-passkey-device-help]').open,true);
  assert.equal(ui.node('[data-passkey-login]').disabled,false);
  assert.equal(ui.prompts.length,0);
  await ui.node('[data-passkey-login]').emit('click');
  assert.equal(ui.calls.some(c=>c.body?.action==='finish-login'),true);
});

test('a stalled or rejected device-support probe cannot block signing in or report a supported device',async () => {
  for (const stall of [false,true]) {
    const pending=deferred();
    const ui=await mount({platform:()=>stall ? pending.promise : Promise.reject(new Error('Capability unavailable'))});
    assert.equal(ui.node('[data-passkey-login]').disabled,false);
    if(stall) { ui.expire(2000); await tick(); }
    assert.doesNotMatch(ui.node('[data-passkey-device]').textContent,/provider is available/);
    await ui.node('[data-passkey-login]').emit('click');
    assert.equal(ui.calls.some(c=>c.body?.action==='finish-login'),true);
  }
});

test('unsupported authenticator failures explain the available paths without submitting a credential',async () => {
  const ui=await mount({prompt:async()=>{throw new DOMException('No authenticator','NotSupportedError');}});
  await ui.node('[data-passkey-save]').emit('click');
  assert.equal(ui.calls.some(c=>c.body?.action==='finish-register'),false);
  assert.match(ui.node('[data-passkey-note]').textContent,/without clearing your progress/);
  assert.equal(ui.node('[data-passkey-device-help]').open,true);
  assert.equal(ui.node('[data-passkey-save]').disabled,false);
});

test('returning login sends the assertion and exposes access even if the credential list refresh fails',async () => {
  const ui=await mount({handle:(path,body,options,calls)=> !body && calls.some(c=>c.body?.action==='finish-login') ? json({error:'Unavailable'},503) : null});
  await ui.node('[data-passkey-login]').emit('click');
  const finish=ui.calls.find(c=>c.body?.action==='finish-login').body;
  assert.equal(finish.response.response.userHandle,b64('player'));
  assert.equal(finish.response.response.signature,b64('signature'));
  assert.ok(ui.events.some(e=>e.type==='geek:passkey-signed-in'));
  assert.match(ui.node('[data-passkey-note]').textContent,/player is signed in.*could not refresh/);
});

test('unsupported browsers keep enrollment disabled and explain the browser and guest options',async () => {
  const ui=await mount({support:false});assert.equal(ui.calls.length,2);
  assert.ok(ui.events.some(e=>e.type==='geek:device-ready'));assert.equal(ui.prompts.length,0);
  assert.equal(ui.node('[data-passkey-save]').disabled,true);
  assert.match(ui.node('[data-passkey-note]').textContent,/can’t use passkeys.*guest.*Use another device/);
});

test('cancelled or timed-out authenticator prompts never submit a proof and allow another tap',async () => {
  for(const timeout of [false,true]) {
    const ui=await mount({prompt:async(method,options)=>{
      if(timeout) {await aborted(options.signal);}
      throw new DOMException('Cancelled','NotAllowedError');
    }});
    const action=ui.node('[data-passkey-login]').emit('click');await tick();
    if(timeout) ui.expire(120000);
    await action;
    assert.equal(ui.calls.some(c=>c.body?.action==='finish-login'),false);
    assert.equal(ui.node('[data-passkey-login]').disabled,false);
  }
});

test('a stalled API request stops after its deadline without retrying or opening the authenticator',async () => {
  const ui=await mount({handle:async(path,body,options)=>{
    if(body?.action==='begin-register') {await aborted(options.signal);throw new Error('Aborted');}
  }});
  const action=ui.node('[data-passkey-save]').emit('click');await tick();ui.expire();await action;
  assert.match(ui.node('[data-passkey-note]').textContent,/Reload to check your saved player/);
  assert.equal(ui.calls.filter(c=>c.body?.action==='begin-register').length,1);
  assert.equal(ui.prompts.length,0);assert.equal(ui.node('[data-passkey-save]').disabled,false);
});

test('double taps cannot open overlapping prompts and linked players retain optional wallet authorization',async () => {
  const pending=deferred(),ui=await mount({walletLinked:true,prompt:()=>pending.promise});
  assert.equal(ui.node('[data-passkey-wallet-help]').hidden,false);
  assert.match(ui.node('[data-passkey-note]').textContent,/signed in/);
  assert.equal(ui.node('[data-passkey-account]').hidden,false);
  const first=ui.node('[data-passkey-login]').emit('click');await tick();
  await ui.node('[data-passkey-login]').emit('click');assert.equal(ui.prompts.length,1);
  pending.resolve(credential(false));await first;
});


test('an unsupported-passkey browser refreshes the approved player and can sign out without a local authenticator',async()=>{
  let approved=false;
  const ui=await mount({support:false,handle:(path,body)=>{
    if(path==='/api/passkeys'&&!body) return json({playerName:approved?'Approved Geek':'Guest Geek',signedIn:approved,walletLinked:false,credentials:[]});
    if(body?.action==='logout')return json({signedOut:true});
  }});
  approved=true;ui.document.dispatchEvent(new CustomEvent('geek:device-signed-in'));await tick();
  assert.equal(ui.node('[data-passkey-player]').textContent,'Approved Geek');
  assert.equal(ui.node('[data-passkey-logout]').hidden,false);assert.equal(ui.node('[data-passkey-logout]').disabled,false);
  assert.equal(ui.node('[data-passkey-save]').disabled,true);assert.equal(ui.node('[data-passkey-login]').disabled,true);
  ui.context.location.reload=()=>{};await ui.node('[data-passkey-logout]').emit('click');
  assert.equal(ui.calls.at(-1).body.action,'logout');assert.equal(ui.prompts.length,0);
});


test('an existing saved-player session shows continuation and management without another login prompt',async()=>{
  const ui=await mount({handle:(path,body)=>path==='/api/passkeys'&&!body?json({playerName:'Returning Geek',signedIn:true,walletLinked:false,credentials:[]}):null});
  assert.equal(ui.node('[data-passkey-login-area]').hidden,true);assert.equal(ui.node('[data-passkey-account]').hidden,false);
  assert.equal(ui.node('[data-passkey-player-row]').hidden,false);assert.equal(ui.prompts.length,0);
  assert.ok(ui.events.some(e=>e.type==='geek:account-status'&&e.detail.signedIn));
  await ui.node('[data-passkey-verify]').emit('click');assert.equal(ui.prompts.length,1);assert.equal(ui.prompts[0].method,'get');
});

test('a guest sees the returning-login path and optional setup without saved-account management',async()=>{
  const ui=await mount();assert.equal(ui.node('[data-passkey-login-area]').hidden,false);
  assert.equal(ui.node('[data-passkey-account]').hidden,true);assert.equal(ui.node('[data-passkey-player-row]').hidden,true);
  assert.match(ui.node('[data-passkey-new-title]').textContent,/New here/);assert.equal(ui.prompts.length,0);
});

test("sign-in on a deleted account's device shows the deletion message instead of silently starting a guest", async () => {
  const ui = await mount({ handle: path => path === '/api/session' ? json({ ok: false, code: 'ACCOUNT_DELETED', error: 'This Geek account was deleted and cannot be signed in to or linked again. Start a new guest profile to keep playing.' }, 410) : null });
  const note = ui.node('[data-passkey-note]').textContent;
  assert.match(note, /account was deleted/); assert.match(note, /Start a new guest/); assert.doesNotMatch(note, /Reload/);
  assert.equal(ui.node('[data-passkey-new-guest]').hidden, false);
  assert.ok(ui.events.some(e => e.type === 'geek:signed-out'));
  assert.ok(ui.events.some(e => e.type === 'geek:account-deleted'));
  assert.ok(!ui.events.some(e => e.type === 'geek:device-ready'));
  assert.deepEqual(ui.calls.map(c => c.path), ['/api/session'], 'no status read or guest work after the deleted reply');
});

// A browser-like server: the deleted cookie gets 410 once from POST /api/session, which expires it.
const deletedServer = ({ keepCookie = false } = {}) => {
  const state = { cookie: 'deleted' };
  const handle = (path, body) => {
    if (path === '/api/session') {
      if (state.cookie === 'deleted') { if (!keepCookie) state.cookie = null; return json({ ok: false, code: 'ACCOUNT_DELETED', error: 'This Geek account was deleted and cannot be signed in to or linked again. Start a new guest profile to keep playing.' }, 410); }
      state.cookie = 'guest'; return json({ ok: true, player: { name: 'Guest Geek' } });
    }
    if (!body) return state.cookie === 'deleted' ? json({ ok: false, code: 'ACCOUNT_DELETED', error: 'deleted' }, 410) : state.cookie ? null : json({ ok: false, error: 'Start a player session first.' }, 401);
    return null;
  };
  return { state, handle };
};

test('reloading sign-in after the deletion message does not loop: the next load is a working guest sign-in', async () => {
  const server = deletedServer();
  const first = await mount({ handle: server.handle });
  assert.match(first.node('[data-passkey-note]').textContent, /account was deleted/);
  assert.equal(server.state.cookie, null, 'the 410 expired the deleted cookie');
  const reload = await mount({ handle: server.handle });
  assert.equal(server.state.cookie, 'guest');
  assert.ok(reload.events.some(e => e.type === 'geek:device-ready'));
  assert.ok(!reload.events.some(e => e.type === 'geek:account-deleted'));
  assert.equal(reload.node('[data-passkey-new-guest]').hidden, true);
  assert.match(reload.node('[data-passkey-note]').textContent, /Choose Sign in/);
});

test('Start a new guest posts /api/session once and opens the normal sign-in without a reload', async () => {
  const server = deletedServer();
  const ui = await mount({ handle: server.handle });
  const button = ui.node('[data-passkey-new-guest]'); assert.equal(button.hidden, false);
  const before = ui.calls.length;
  await button.emit('click'); await tick();
  assert.deepEqual(ui.calls.slice(before).map(c => [c.path, c.body ? 'POST' : 'GET']), [['/api/session', 'POST'], ['/api/passkeys', 'GET']]);
  assert.equal(server.state.cookie, 'guest'); assert.equal(button.hidden, true); assert.equal(button.disabled, false);
  assert.ok(ui.events.some(e => e.type === 'geek:device-ready'));
  assert.match(ui.node('[data-passkey-note]').textContent, /Choose Sign in/);
  assert.equal(ui.node('[data-passkey-login]').disabled, false);
});

test('if the deleted cookie somehow survives, each tap is one request and the message stays (no automatic loop)', async () => {
  const server = deletedServer({ keepCookie: true });
  const ui = await mount({ handle: server.handle });
  for (let i = 0; i < 2; i++) await ui.node('[data-passkey-new-guest]').emit('click');
  await tick();
  assert.equal(ui.calls.filter(c => c.path === '/api/session').length, 3);
  assert.equal(ui.calls.length, 3, 'no status reads or retries beyond the taps');
  assert.match(ui.node('[data-passkey-note]').textContent, /account was deleted/);
  assert.equal(ui.node('[data-passkey-new-guest]').hidden, false);
});
