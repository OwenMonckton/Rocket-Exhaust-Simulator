import { describe, expect, it } from 'vitest';
import page from '../../index.html?raw';
import { createSpeaker, spokenLine } from './spoken';

describe('the readings, said aloud (what a screen reader is given)', () => {
  const parts = {
    run: 'Live readings',
    thrust: '845 kN',
    isp: '283 s',
    gauges: [
      { label: 'Wall stress', pct: 60 },
      { label: 'Heat load', pct: 34 },
    ],
    notes: '',
  };

  it('says what the figures are, then thrust, efficiency and each gauge', () => {
    expect(spokenLine(parts)).toBe('Live readings. Thrust 845 kN. Efficiency 283 s. Wall stress 60%, Heat load 34%.');
  });

  it('ends with the warning under the gauges, when there is one', () => {
    expect(spokenLine({ ...parts, notes: 'Running rough: the mixture is at the edge of what will burn.' })).toBe(
      'Live readings. Thrust 845 kN. Efficiency 283 s. Wall stress 60%, Heat load 34%. Running rough: the mixture is at the edge of what will burn.',
    );
  });

  it('says only the reason when there are no figures to give', () => {
    expect(spokenLine({ run: '', thrust: '', isp: '', gauges: [], notes: 'No answer: the chemistry did not settle.' })).toBe(
      'No answer: the chemistry did not settle.',
    );
    expect(spokenLine({ run: '', thrust: '', isp: '', gauges: [], notes: '' })).toBe('');
  });
});

describe('when the readings are said', () => {
  it('says nothing for what is on the page when it opens', () => {
    const speak = createSpeaker();
    expect(speak('a', 0)).toBeNull();
    expect(speak('a', 60000)).toBeNull();
  });

  it('waits for a change to hold still, then says it once', () => {
    const speak = createSpeaker(1200, 6000);
    speak('a', 0);
    expect(speak('b', 100)).toBeNull();
    expect(speak('b', 1200)).toBeNull();
    expect(speak('b', 1300)).toBe('b');
    expect(speak('b', 5000)).toBeNull();
  });

  it('does not say every step of a slider being dragged', () => {
    const speak = createSpeaker(1200, 6000);
    speak('a', 0);
    const said: string[] = [];
    for (let t = 100; t <= 3000; t += 100) {
      const line = speak(`drag ${t}`, t);
      if (line) said.push(line);
    }
    expect(said).toEqual([]);
    expect(speak('drag 3000', 4300)).toBe('drag 3000');
  });

  it('speaks now and then through a long change, such as a climb', () => {
    const speak = createSpeaker(1200, 6000);
    speak('a', 0);
    const said: number[] = [];
    for (let t = 100; t <= 20000; t += 100) if (speak(`climb ${t}`, t)) said.push(t);
    expect(said).toEqual([6100, 12200, 18300]);
  });

  it('says nothing when a change is undone before it settles', () => {
    const speak = createSpeaker(1200, 6000);
    speak('a', 0);
    speak('b', 100);
    expect(speak('a', 200)).toBeNull();
    expect(speak('a', 5000)).toBeNull();
  });
});

describe('the way to Fire from the keyboard', () => {
  it('is the first thing on the page: a link straight to the Fire button', () => {
    const body = page.slice(page.indexOf('<body>'));
    const first = body.match(/<(a|button|select|input|summary)\b[^>]*>/)![0];
    expect(first).toContain('href="#fire"');
    expect(first).toContain('class="skip"');
    expect(page).toContain('id="fire"');
  });
});
