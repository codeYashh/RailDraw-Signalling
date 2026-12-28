import test from 'node:test';
import assert from 'node:assert/strict';
import { ContinuousVoiceController } from '../frontend/src/services/voiceEngine.ts';

function makeFakeRecognizerFactory() {
  const instances = [];
  const createRecognizer = () => {
    const rec = {
      continuous: false,
      interimResults: false,
      lang: '',
      onresult: null,
      onerror: null,
      onend: null,
      started: false,
      stopped: false,
      aborted: false,
      start() {
        this.started = true;
      },
      stop() {
        this.stopped = true;
      },
      abort() {
        this.aborted = true;
      },
      emitFinal(text) {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: text } }],
        });
      },
      emitInterim(text) {
        this.onresult?.({
          resultIndex: 0,
          results: [{ isFinal: false, 0: { transcript: text } }],
        });
      },
      emitError(err) {
        this.onerror?.({ error: err });
      },
      emitEnd() {
        this.onend?.();
      },
    };
    instances.push(rec);
    return rec;
  };
  return { instances, createRecognizer };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('1. Mid-sentence silence pause restarts cleanly with fresh recognizer and preserves full buffer', async () => {
  const fake = makeFakeRecognizerFactory();
  const states = [];
  const ctrl = new ContinuousVoiceController({
    createRecognizer: fake.createRecognizer,
    onStateChange: (s) => states.push(s),
    restartDelayMs: 25,
    inactivityLimitMs: 10_000,
  });

  assert.equal(ctrl.start(), true);
  assert.equal(fake.instances.length, 1);

  // First half of sentence
  fake.instances[0].emitFinal('Cable route from L1');
  // Simulate Google Speech engine ending after 5-8s silence
  fake.instances[0].emitError('no-speech');
  fake.instances[0].emitEnd();

  await wait(60);
  // Fresh recognizer instance spawned!
  assert.equal(fake.instances.length, 2);
  assert.equal(ctrl.getState().status, 'listening');

  // Second half of sentence
  fake.instances[1].emitFinal('to L12 total 500 metres');
  assert.equal(ctrl.getState().buffer, 'Cable route from L1 to L12 total 500 metres');

  ctrl.stop();
  ctrl.destroy();
});

test('2. Two separate speech bursts with long gap capture both & live partial preview works', async () => {
  const fake = makeFakeRecognizerFactory();
  const ctrl = new ContinuousVoiceController({
    createRecognizer: fake.createRecognizer,
    onStateChange: () => {},
    restartDelayMs: 20,
    inactivityLimitMs: 10_000,
  });

  ctrl.start();
  fake.instances[0].emitInterim('150 metres');
  assert.equal(ctrl.getFullTranscript(), '150 metres');
  fake.instances[0].emitFinal('150 metres normal trench');
  fake.instances[0].emitError('speech-timeout');
  fake.instances[0].emitEnd();

  await wait(50);
  fake.instances[1].emitInterim('40 metres');
  assert.equal(ctrl.getFullTranscript(), '150 metres normal trench 40 metres');
  fake.instances[1].emitFinal('40 metres GI pipe');
  assert.equal(ctrl.getState().buffer, '150 metres normal trench 40 metres GI pipe');
  ctrl.destroy();
});

test('3. Stop works instantly, cancels pending restart, and preserves buffer', async () => {
  const fake = makeFakeRecognizerFactory();
  const ctrl = new ContinuousVoiceController({
    createRecognizer: fake.createRecognizer,
    onStateChange: () => {},
    restartDelayMs: 80,
    inactivityLimitMs: 10_000,
  });

  ctrl.start();
  fake.instances[0].emitFinal('SPM to BTJ 350 m');
  fake.instances[0].emitEnd(); // schedules restart in 80ms
  ctrl.stop(); // cancels restart immediately

  await wait(120);
  assert.equal(fake.instances.length, 1);
  assert.equal(ctrl.getState().status, 'idle');
  assert.equal(ctrl.getState().buffer, 'SPM to BTJ 350 m');
  ctrl.destroy();
});

test('4. Repeated rapid start/stop does not crash', () => {
  const fake = makeFakeRecognizerFactory();
  const ctrl = new ContinuousVoiceController({
    createRecognizer: fake.createRecognizer,
    onStateChange: () => {},
    restartDelayMs: 20,
  });

  for (let i = 0; i < 10; i++) {
    ctrl.start();
    ctrl.pause();
    ctrl.resume();
    ctrl.stop();
  }
  assert.equal(ctrl.getState().status, 'idle');
  ctrl.destroy();
});

test('5. Permission denial, network error, audio-capture, and background stop handled properly', () => {
  const fake = makeFakeRecognizerFactory();
  const ctrl = new ContinuousVoiceController({
    createRecognizer: fake.createRecognizer,
    onStateChange: () => {},
  });

  ctrl.start();
  fake.instances[0].emitError('not-allowed');
  assert.equal(ctrl.getState().status, 'error');
  assert.match(ctrl.getState().error || '', /permission denied/i);

  ctrl.start();
  fake.instances[1].emitError('network');
  assert.equal(ctrl.getState().status, 'error');
  assert.match(ctrl.getState().error || '', /internet|offline/i);

  ctrl.start();
  ctrl.handleBackground();
  assert.equal(ctrl.getState().status, 'paused');

  ctrl.setLang('hi-IN');
  assert.equal(ctrl.getState().lang, 'hi-IN');
  ctrl.clear();
  assert.equal(ctrl.getState().buffer, '');
  ctrl.destroy();
});
