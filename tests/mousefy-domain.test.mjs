import test from 'node:test';
import assert from 'node:assert/strict';
import { mousefyOAuthOrigin, mousefyOAuthProviderState, mousefyOAuthCallback, manychatOAuthCookie } from '../src/lib/instagram-oauth.server.ts';
import { adsOAuthHost, adsOAuthProviderState, adsOAuthCallback } from '../src/lib/tracking/ads-oauth-origin.server.ts';
import { validateInstagramLogin } from '../tools/hot-profiles/instagram-login.mjs';

const legacy = 'https://mausehot.vercel.app';
const brand = 'https://mousefy.online';
process.env.APP_BASE_URL = legacy;
process.env.META_GRAPH_API_VERSION = 'v24.0';
process.env.INSTAGRAM_OAUTH_STATE_SECRET = 'test-only-secret'.repeat(4);
const raw = 'a'.repeat(43);
for (const [product, path] of [['instagram','/api/instagram/oauth/callback'],['direct','/api/manychat/oauth/callback']]) {
  test(product + ' preserves legacy and binds domain, product and signed state', async () => {
    const signed = await mousefyOAuthProviderState(product, brand, raw);
    const url = new URL(path, legacy);
    url.search = new URLSearchParams({state:signed,code:'demo',next:'https://example.org',access_token:'blocked'});
    const first = await mousefyOAuthCallback(product, url.href);
    assert.equal(first.kind,'relay');
    const next = new URL(first.response.headers.get('Location'));
    assert.equal(next.origin,brand);
    assert.equal(next.pathname,path);
    assert.deepEqual([...next.searchParams.keys()],['state','code']);
    const finish = await mousefyOAuthCallback(product,next.href);
    assert.equal(finish.params.get('state'),raw);
    assert.equal(finish.providerState,signed);
    for(const bad of [signed+'.',signed+'x',await mousefyOAuthProviderState(product==='direct'?'instagram':'direct',brand,raw)]){
      url.searchParams.set('state',bad);
      assert.equal((await mousefyOAuthCallback(product,url.href)).kind,'invalid');
    }
    url.searchParams.set('state',raw);
    assert.equal((await mousefyOAuthCallback(product,url.href)).kind,'complete');
    assert.equal((await mousefyOAuthCallback(product,url.href.replace(legacy,brand))).kind,'invalid');
    assert.throws(()=>mousefyOAuthOrigin(brand+'.example.org'));
    assert.equal(await mousefyOAuthProviderState(product,legacy,raw),raw);
    if(product==='instagram'){
      const input={authorizationUrl:'https://www.instagram.com/oauth/authorize?'+new URLSearchParams({redirect_uri:legacy+path,state:signed}),cookie:{url:brand,value:signed,maxAge:600,name:'__Host-instagram-oauth'}};
      assert.equal(validateInstagramLogin(input,brand).cookie.url,brand+'/');
      assert.throws(()=>validateInstagramLogin(input,brand+'.example.org'));
    } else {
      assert.equal(manychatOAuthCookie(legacy).name,'manychat_consent');
      assert.equal(manychatOAuthCookie(brand).options.path,'/');
    }
  });
}
test('ads round trip keeps legacy callbacks and rejects unrelated origins',()=>{
  const key=Buffer.alloc(32,1);
  for(const path of ['/api/google/oauth/callback','/api/meta/oauth/callback']){
    const redirect=legacy+path;
    const signed=adsOAuthProviderState(raw,adsOAuthHost(new URL(brand),redirect),redirect,key);
    const url=new URL(redirect+'?state='+signed+'&code=demo');
    const relay=adsOAuthCallback(url,redirect,key).relay;
    const next=new URL(relay.headers.get('Location'));
    assert.equal(next.origin,brand);
    assert.equal(adsOAuthCallback(next,redirect,key).state,raw);
    assert.deepEqual(adsOAuthCallback(next,redirect+'x',key),{});
    assert.equal(adsOAuthHost(new URL(brand+'.example.org'),redirect),null);
    assert.equal(adsOAuthCallback(new URL(redirect+'?state='+raw),redirect,key).state,raw);
  }
});

test("three Instagram authorizations and three Direct consents can finish out of order", async () => {
  const { oauthAttemptCookie, instagramOAuthCookieName } = await import("../src/lib/instagram-oauth.server.ts");
  for (const origin of [legacy, brand]) {
    const jar = new Map();
    const pending = [];
    for (const [product,path] of [["instagram","/api/instagram/oauth/callback"],["direct","/api/manychat/oauth/callback"]]) {
      const base = product === "instagram" ? instagramOAuthCookieName() : manychatOAuthCookie(origin).name;
      for (const id of ["one","two","three"]) {
        const state = await mousefyOAuthProviderState(product, origin, id);
        jar.set(await oauthAttemptCookie(base, state), product + id);
        pending.push({product,path,base,state,id});
      }
    }
    assert.equal(jar.size, 6);
    for (const i of [4,2,0,5,1,3]) {
      const {product,path,base,state,id} = pending[i];
      let flow = await mousefyOAuthCallback(product, legacy + path + "?state=" + encodeURIComponent(state));
      if (flow.kind === "relay") flow = await mousefyOAuthCallback(product, flow.response.headers.get("Location"));
      assert.equal(flow.kind, "complete");
      const name = await oauthAttemptCookie(base, flow.providerState ?? flow.params.get("state"));
      assert.equal(jar.get(name), product + id);
      jar.delete(name);
    }
    assert.equal(jar.size, 0);
  }
});
