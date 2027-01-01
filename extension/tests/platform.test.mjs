// Twitch and YouTube LIVE rooms share the TikTok room identity with a platform
// prefix: twitch:<login> and youtube:<videoId>. Tests cover valid rooms,
// reserved Twitch paths, YouTube watch/live forms, and rejected look-alikes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { room, platformOf, roomName, PLATFORMS } from '../shared.js';

test('Twitch channel logins become twitch:<login> and reserved paths are rejected', () => {
  assert.equal(room('https://www.twitch.tv/xqc'), 'twitch:xqc');
  assert.equal(room('https://www.twitch.tv/XQC/'), 'twitch:xqc');
  assert.equal(room('https://www.twitch.tv/some_Channel?sr=a'), 'twitch:some_channel');
  // Real Twitch channel logins whose names collide with old route names.
  for (const login of ['product', 'creator', 'onboarding', 'payouts', 'chat']) {
    assert.equal(room(`https://www.twitch.tv/${login}`), `twitch:${login}`);
  }
  // Legacy 2-3 char logins stay valid; 25 chars is the max; no leading underscore.
  assert.equal(room('https://www.twitch.tv/ab'), 'twitch:ab');
  assert.equal(room('https://www.twitch.tv/' + 'a'.repeat(25)), 'twitch:' + 'a'.repeat(25));
  assert.equal(room('https://www.twitch.tv/_xqc'), '');
  assert.equal(room('https://www.twitch.tv/' + 'a'.repeat(26)), '');
  for (const route of [
    'clips',
    'gifts',
    'bits',
    'community',
    'browse',
    'support',
    'legal',
    'download',
    'gift',
  ])
    assert.equal(room(`https://www.twitch.tv/${route}`), '', route);
  for (const url of [
    'https://www.twitch.tv/',
    'https://www.twitch.tv/directory',
    'https://www.twitch.tv/directory/category/just-chatting',
    'https://www.twitch.tv/settings/profile',
    'https://www.twitch.tv/videos/123',
    'https://www.twitch.tv/search?term=xqc',
    'https://www.twitch.tv/wallet',
    'https://www.twitch.tv/login',
    'https://www.twitch.tv/xqc/videos',
    'https://www.twitch.tv/x',
    'https://www.twitch.tv/this-login-is-way-too-long-to-be-real',
    'https://www.twitch.tv.evil.test/xqc',
    'http://www.twitch.tv/xqc',
    'https://user:pass@www.twitch.tv/xqc',
  ]) {
    assert.equal(room(url), '', String(url));
  }
});

test('YouTube LIVE rooms become youtube:<videoId> for watch and live URLs', () => {
  assert.equal(room('https://www.youtube.com/watch?v=hLJcoWuwiXo'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://www.youtube.com/watch?v=hLJcoWuwiXo&t=30s'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://www.youtube.com/live/hLJcoWuwiXo'), 'youtube:hLJcoWuwiXo');
  assert.equal(
    room('https://www.youtube.com/watch?v=hLJcoWuwiXo/'),
    'youtube:hLJcoWuwiXo',
    'pasted watch URLs with a trailing slash on the id still resolve',
  );
  assert.equal(room('https://www.youtube.com/live/hLJcoWuwiXo/?x=1'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://m.youtube.com/watch?v=hLJcoWuwiXo'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://youtu.be/hLJcoWuwiXo'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://youtu.be/hLJcoWuwiXo?t=10'), 'youtube:hLJcoWuwiXo');
  assert.equal(room('https://www.youtube.com/shorts/hLJcoWuwiXo'), 'youtube:hLJcoWuwiXo');
  for (const url of [
    'https://www.youtube.com/',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/live_chat?continuation=abc',
    'https://www.youtube.com/live_chat_replay?continuation=abc',
    'https://www.youtube.com/shorts/',
    'https://youtu.be/',
    'https://youtu.be/short',
    'https://www.youtube.com/results?search_query=live',
    'https://youtube.com.evil.test/watch?v=hLJcoWuwiXo',
    'http://www.youtube.com/watch?v=hLJcoWuwiXo',
  ]) {
    assert.equal(room(url), '', String(url));
  }
});

test('platformOf and roomName decode canonical room ids for the panel', () => {
  assert.equal(platformOf('@taro'), 'tiktok');
  assert.equal(platformOf('twitch:xqc'), 'twitch');
  assert.equal(platformOf('youtube:hLJcoWuwiXo'), 'youtube');
  assert.equal(platformOf(''), '');
  assert.equal(platformOf('other:thing'), '');
  assert.equal(roomName('@taro'), '@taro');
  assert.equal(roomName('twitch:xqc'), 'xqc');
  assert.equal(roomName('youtube:hLJcoWuwiXo'), 'hLJcoWuwiXo');
  assert.equal(roomName(''), '');
  assert.equal(PLATFORMS.tiktok.short, 'TikTok');
  assert.equal(PLATFORMS.twitch.label, 'Twitch');
  assert.equal(PLATFORMS.youtube.label, 'YouTube LIVE');
});
