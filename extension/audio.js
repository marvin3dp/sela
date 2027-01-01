// The same side-panel document mints and redeems the single-use stream ID.
export async function capture(tabId, onFrame, onEnd, signal, env = globalThis) {
  let stream,
    ctx,
    source,
    filter,
    tap,
    stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener('abort', stop);
    for (const t of stream?.getTracks() || []) {
      t.removeEventListener('ended', onEnd);
      t.stop();
    }
    if (tap) {
      // Flush the partial 100 ms frame before detaching so the last few
      // milliseconds of speech are sent (padded with zeros by the worklet).
      try {
        tap.port.postMessage({ type: 'flush' });
      } catch (_) {
        /* port already closed */
      }
      tap.onprocessorerror = null;
      tap.port.onmessage = null;
      tap.port.close();
      tap.disconnect();
    }
    filter?.disconnect();
    source?.disconnect();
    ctx?.close().catch(() => {});
  }
  try {
    signal.throwIfAborted();
    const id = await env.chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    signal.throwIfAborted();
    if (!id) throw new Error('TAB');
    stream = await env.navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } },
      video: false,
    });
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    const [track] = stream.getAudioTracks();
    if (track?.readyState !== 'live') throw new Error('AUDIO');
    track.addEventListener(
      'ended',
      () => {
        if (stopped) return;
        stop();
        onEnd();
      },
      { once: true },
    );
    ctx = new env.AudioContext();
    source = ctx.createMediaStreamSource(stream);
    source.connect(ctx.destination); // Restore unmodified stereo playback (tabCapture mutes it).
    if (ctx.state === 'suspended') await ctx.resume();
    signal.throwIfAborted();
    await ctx.audioWorklet.addModule(env.chrome.runtime.getURL('worklet.js'));
    signal.throwIfAborted();
    tap = new env.AudioWorkletNode(ctx, 'sela-pcm', {
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      numberOfInputs: 1,
      numberOfOutputs: 0,
    });
    tap.port.onmessage = ({ data }) => {
      if (!stopped) onFrame(data.pcm, data.peak);
    };
    tap.onprocessorerror = () => {
      if (stopped) return;
      stop();
      onEnd();
    };
    // Tab audio is never cleaned by the browser: music beds and rumble go
    // straight to the recognizer. A gentle high-pass drops the low end that
    // carries most of the energy in music, while leaving speech intact.
    filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 120;
    filter.Q.value = 0.7;
    source.connect(filter);
    filter.connect(tap);
    return stop;
  } catch (err) {
    stop();
    throw err;
  }
}
