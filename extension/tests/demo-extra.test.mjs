// Exhaustive checks for extension/demo.js: script shape, timeline stepping,
// comment offsets, photo avatars and every draft-translation branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCRIPT, PERIOD, LENGTH, DEMO_PHOTOS, examples, translateDraftDemo } from '../demo.js';

test('demo script is a 3-language host/chat timeline with bundled photos', () => {
  assert.ok(SCRIPT.length >= 12);
  assert.equal(LENGTH, SCRIPT.length * PERIOD);
  assert.equal(PERIOD, 5000);
  for (const [i, turn] of SCRIPT.entries()) {
    assert.equal(turn.host.length, 3, `turn ${i} host has ja/id/en`);
    for (const text of turn.host) assert.ok(text.trim().length > 0, `turn ${i} host text`);
    assert.ok(turn.chat.length >= 1, `turn ${i} has comments`);
    for (const row of turn.chat) {
      assert.equal(row.length, 4, `turn ${i} comment has author/ja/id/en`);
      for (const cell of row) assert.equal(typeof cell, 'string');
      assert.ok(row[0].length > 0 && row[0].length <= 24, `author ${row[0]}`);
    }
  }
  assert.deepEqual(Object.keys(DEMO_PHOTOS).sort(), ['minji_02', 'theo.wav', 'yuki.sora']);
  for (const src of Object.values(DEMO_PHOTOS)) assert.match(src, /^assets\/[a-z]+\.jpg$/);
});

test('examples steps through turns, localizes to id/en and reveals replies on schedule', () => {
  const start = examples(0, 'id');
  assert.equal(start.step, 0);
  assert.deepEqual(start.hosts, [
    { id: 'h1', text: SCRIPT[0].host[0], translation: SCRIPT[0].host[1] },
  ]);
  assert.equal(start.comments.length, 3, 'first three comments are present from t=0');
  assert.deepEqual(
    start.comments.map((c) => c.id),
    ['c1', 'c2', 'c3'],
  );
  assert.equal(start.comments[0].author, 'yuki.sora');
  assert.equal(start.comments[0].avatar, 'assets/yuki.jpg');
  assert.equal(start.comments[1].avatar, 'assets/minji.jpg');
  assert.equal(start.comments[2].avatar, 'assets/theo.jpg');
  assert.equal(start.comments[0].translation, SCRIPT[0].chat[0][2], 'id translation column');
  assert.equal(
    'avatar' in examples(3400, 'id').comments[3],
    false,
    'non-photo comment has no avatar',
  );

  const early = examples(3399, 'id');
  assert.equal(early.comments.length, 3, 'fourth comment waits for 3400ms');
  const fourth = examples(3400, 'id');
  assert.equal(fourth.comments.length, 4);
  assert.equal(fourth.comments[3].author, 'luna.sun');
  assert.equal(fourth.step, 0);

  const beforeNext = examples(PERIOD - 1, 'id');
  assert.equal(beforeNext.step, 0);
  assert.equal(beforeNext.hosts.length, 1);
  const next = examples(PERIOD, 'id');
  assert.equal(next.step, 1);
  assert.equal(next.hosts.length, 2);
  assert.equal(next.hosts[1].id, 'h2');
  assert.equal(next.comments.length, 4, 'turn 1 comment arrives at +1200ms');
  assert.equal(examples(PERIOD + 1199, 'id').comments.length, 4);
  assert.equal(examples(PERIOD + 1200, 'id').comments.length, 5);
  assert.equal(examples(PERIOD + 1200, 'id').comments[4].id, 'c5');

  const en = examples(0, 'en');
  assert.equal(en.hosts[0].translation, SCRIPT[0].host[2], 'en translation column');
  assert.equal(en.comments[0].translation, SCRIPT[0].chat[0][3]);

  const end = examples(LENGTH, 'en');
  assert.equal(end.step, SCRIPT.length - 1);
  assert.equal(end.hosts.length, SCRIPT.length);
  const totalChat = SCRIPT.reduce((n, t) => n + t.chat.length, 0);
  assert.equal(end.comments.length, totalChat, 'every comment arrives by LENGTH');
  assert.deepEqual(
    end.comments.map((c) => c.id),
    Array.from({ length: totalChat }, (_, i) => `c${i + 1}`),
  );
  assert.equal(examples(LENGTH * 10, 'id').hosts.length, SCRIPT.length, 'time clamps at the end');
  assert.equal(examples(-50, 'id').hosts.length, 0, 'negative time yields no turn');
  assert.equal(
    examples(0, 'fr').hosts[0].translation,
    SCRIPT[0].host[1],
    'non-en falls back to id',
  );
});

test('demo draft translation covers every preset reply plus keyword fallbacks', () => {
  const presets = [
    ['lagunya enak', 'めっちゃいい曲！', 'Lagunya enak banget!', 'Such a great song!'],
    ['lagunya enak banget', 'めっちゃいい曲！', 'Lagunya enak banget!', 'Such a great song!'],
    ['keren', '最高にかっこいい！', 'Keren banget!', 'So awesome!'],
    ['keren parah', '最高にかっこいい！', 'Keren banget!', 'So awesome!'],
    [
      'suaranya bagus banget',
      '歌声がすごくきれい！',
      'Suaranya bagus banget!',
      'Your voice is so beautiful!',
    ],
    [
      'suaramu merdu',
      '歌声がすごくきれい！',
      'Suaranya bagus banget!',
      'Your voice is so beautiful!',
    ],
    [
      'halo dari jakarta',
      'インドネシアから聴いてます！',
      'Halo dari Indonesia!',
      'Listening from Indonesia!',
    ],
    [
      'salam dari bali',
      'インドネシアから聴いてます！',
      'Halo dari Indonesia!',
      'Listening from Indonesia!',
    ],
    ['semangat', '応援してます、頑張って！', 'Semangat terus!', 'Cheering for you, keep it up!'],
    [
      'semangat kak',
      '応援してます、頑張って！',
      'Semangat terus!',
      'Cheering for you, keep it up!',
    ],
    [
      'request lagu dong',
      'もう一曲リクエストしてもいいですか？',
      'Boleh request satu lagu lagi?',
      'May I request one more song?',
    ],
    [
      'nyanyi lagi',
      'もう一曲リクエストしてもいいですか？',
      'Boleh request satu lagu lagi?',
      'May I request one more song?',
    ],
    ['terima kasih', 'ありがとうございます！', 'Terima kasih!', 'Thank you so much!'],
    ['makasih ya', 'ありがとうございます！', 'Terima kasih!', 'Thank you so much!'],
    ['selamat malam', 'こんばんは！', 'Selamat malam!', 'Good evening!'],
    ['good night', 'こんばんは！', 'Selamat malam!', 'Good evening!'],
    ['i love this song', 'この曲すごく好きです！', 'Aku suka banget lagu ini!', 'Love this song!'],
    ['love this song', 'この曲すごく好きです！', 'Aku suka banget lagu ini!', 'Love this song!'],
  ];
  for (const [input, text, , enText] of presets) {
    assert.deepEqual(translateDraftDemo(input), { text, lang: 'ja', idText: input, enText }, input);
  }
  const keywords = [
    ['lagu barumu keren', '素敵な曲をありがとう！', 'Thanks for the lovely song!'],
    ['song request please', '素敵な曲をありがとう！', 'Thanks for the lovely song!'],
    ['main gitar dong', 'ギターの音色が最高です！', 'Your acoustic guitar sounds amazing!'],
    ['acoustic version', 'ギターの音色が最高です！', 'Your acoustic guitar sounds amazing!'],
    ['suara kamu', 'とても素敵な歌声ですね！', 'Such a soothing voice!'],
    ['your voice is nice', 'とても素敵な歌声ですね！', 'Such a soothing voice!'],
    [
      'besok live lagi?',
      '明日の配信も楽しみにしてます！',
      "Looking forward to tomorrow's stream too!",
    ],
    [
      'see you tomorrow',
      '明日の配信も楽しみにしてます！',
      "Looking forward to tomorrow's stream too!",
    ],
  ];
  for (const [input, text, enText] of keywords) {
    const out = translateDraftDemo(input);
    assert.equal(out.text, text, input);
    assert.equal(out.enText, enText, input);
    assert.equal(out.lang, 'ja');
  }
  const generic = translateDraftDemo('video ini keren sekali buat ditonton malam ini');
  assert.equal(generic.text, '素敵な配信ですね！応援してます');
  assert.equal(generic.enText, 'Lovely stream, cheering for you!');
});

test('demo draft translation handles handles, emoji, Japanese passthrough and limits', () => {
  assert.equal(translateDraftDemo(''), null);
  assert.equal(translateDraftDemo('   '), null);
  assert.equal(translateDraftDemo(null), null);
  assert.equal(translateDraftDemo(undefined), null);
  const withHandle = translateDraftDemo('@aoi.music lagunya enak banget 🎸');
  assert.equal(withHandle.text, 'めっちゃいい曲！ @aoi.music 🎸');
  assert.equal(withHandle.enText, 'Such a great song! @aoi.music 🎸');
  assert.equal(withHandle.lang, 'ja');
  assert.equal(
    translateDraftDemo('こんにちは！').text,
    'こんにちは！',
    'Japanese input is passed through',
  );
  assert.equal(translateDraftDemo('こんにちは！').enText, 'こんにちは！');
  assert.equal(translateDraftDemo('@only.handle').text, '@only.handle');
  assert.equal(translateDraftDemo('🎸🎸').text, '🎸🎸');
  assert.equal(translateDraftDemo('🎸🎸').lang, 'ja');
  assert.equal(translateDraftDemo('lagunya enak 🎸🎸🎸').text, 'めっちゃいい曲！ 🎸 🎸 🎸');
  const long = translateDraftDemo('a'.repeat(200));
  assert.ok(long.idText.length <= 150);
  assert.ok(long.text.length <= 150);
  assert.equal(
    translateDraftDemo('  halo   dari   indonesia  ').text,
    'インドネシアから聴いてます！',
  );
});
