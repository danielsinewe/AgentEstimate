import { type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ values: [] as unknown[], tracked: vi.fn(), choose: vi.fn(() => 'granted') }));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useEffect: () => {},
  useMemo: (compute: () => unknown) => compute(),
  useRef: () => ({ current: null }),
  useState: (initial: unknown) => [state.values.length ? state.values.shift() : typeof initial === 'function' ? initial() : initial, vi.fn()],
  useSyncExternalStore: () => 'granted',
}));
vi.mock('./lib/public-datafast', () => ({
  trackDataFast: state.tracked, chooseDataFastConsent: state.choose,
  mountDataFast: vi.fn(), datafastChoice: () => 'granted',
  publicDataFastContext: () => true, setDataFastAnonymousContext: vi.fn(),
}));
vi.mock('./lib/supabase', () => ({}));
vi.mock('@agent-eta/core', () => ({ formatDuration: vi.fn() }));
import LandingPage from './LandingPage';
import PublicAhrefs from './PublicAhrefsConsent';

type Element = ReactElement<Record<string, unknown>>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children as ReactNode)];
}

function click(element: Element | undefined, event?: unknown) {
  const onClick = element?.props.onClick;
  if (typeof onClick !== 'function') throw new Error('Expected an onClick handler');
  onClick(event);
}

beforeEach(() => {
  state.values = [];
  state.tracked.mockClear();
  state.choose.mockClear();
  vi.stubGlobal('window', { location: { href: 'https://agentestimate.vercel.app/', hash: '' } });
  vi.stubGlobal('navigator', {});
});

afterEach(() => vi.unstubAllGlobals());

describe('public CLI demo link wiring', () => {
  it('counts the real native link without intercepting navigation or changing video controls', () => {
    const tree = elements(LandingPage());
    const links = tree.filter((element) => element.type === 'a' && element.props.href === '#demo');
    expect(links).toHaveLength(1);
    expect(links[0]?.props.children).toBe('CLI demo');
    expect(state.tracked).not.toHaveBeenCalled();
    const event = { preventDefault: vi.fn() };
    click(links[0], event);
    expect(state.tracked.mock.calls).toEqual([['agenteta_demo_clicked']]);
    expect(event.preventDefault).not.toHaveBeenCalled();
    const video = tree.find((element) => element.type === 'video');
    expect(video?.props.controls).toBe(true);
    expect(Object.keys(video?.props ?? {}).filter((key) => key.startsWith('on'))).toEqual([]);
    const install = tree.find((element) => element.type === 'a' && String(element.props.href).endsWith('#plugin--hooks'));
    click(install);
    expect(state.tracked.mock.calls[1]).toEqual(['agenteta_plugin_install_clicked']);
  });

  it('grants the demo scope only from the displayed updated DataFast choice', () => {
    state.values = ['granted', true, false, null, true];
    const tree = elements(PublicAhrefs());
    expect(tree.some((element) => element.type === 'p' && String(element.props.children).includes('CLI demo link'))).toBe(true);
    const allow = tree.find((element) => element.type === 'button' && element.props.children === 'Allow DataFast');
    click(allow, { nativeEvent: { isTrusted: false } });
    expect(state.choose).not.toHaveBeenCalled();
    click(allow, { nativeEvent: { isTrusted: true } });
    expect(state.choose.mock.calls).toEqual([[true, true, true]]);
    const decline = tree.find((element) => element.type === 'button' && element.props.children === 'Decline DataFast');
    click(decline);
    expect(state.choose.mock.calls[1]).toEqual([false, false, false]);
  });

  it('keeps an existing complete choice closed until preferences are reopened', () => {
    state.values = ['granted', true, false, null, false];
    const tree = elements(PublicAhrefs());
    expect(tree.some((element) => element.props.children === 'Visit analytics preferences')).toBe(true);
    expect(tree.some((element) => element.props.children === 'Allow DataFast')).toBe(false);
    expect(state.choose).not.toHaveBeenCalled();
  });
});
