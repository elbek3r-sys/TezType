// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { Keyboard } from '../src/components/Keyboard';
import { PROFILE_STORAGE_KEY, serialize, createDefaultProfile } from '../src/controller/profiles';
import { memoryStore } from '../src/controller/storage';
import { createAppStore, setAppStore } from '../src/store';
import { WORDS } from './helpers';

afterEach(cleanup);

const deps = () => ({ now: () => 1_700_000_000_000, perfNow: () => performance.now() });

describe('App (jsdom)', () => {
  it('buzilgan localStorage bilan ham ochiladi va ogohlantiradi', () => {
    setAppStore(createAppStore({ storage: memoryStore({ [PROFILE_STORAGE_KEY]: '{{{' }), ...deps() }));
    render(<App />);
    expect(screen.getByText(/xush kelibsiz/)).toBeTruthy();
    expect(screen.getByText(/JSON xato/)).toBeTruthy();
    fireEvent.click(screen.getByText('6–12'));
    fireEvent.click(screen.getByText('Boshlash'));
    expect(screen.getByText('5 ta jon soʻzi')).toBeTruthy();
  });

  it('saqlangan profil bilan bosh sahifa, darslar va arena ochiladi', () => {
    const p = { ...createDefaultProfile({ shell: 'kids', nowMs: 5 }), lifeWords: WORDS };
    setAppStore(createAppStore({ storage: memoryStore({ [PROFILE_STORAGE_KEY]: serialize(p) }), ...deps() }));
    render(<App />);
    fireEvent.click(screen.getAllByText('Darslar')[0]!);
    expect(screen.getByText(/Darslar 1–9/)).toBeTruthy();
    fireEvent.click(screen.getByText('Arena'));
    expect(screen.getByText(/Bot Arena/)).toBeTruthy();
    expect(screen.queryByText('Afsona')).toBeNull(); // bolalarga 6-daraja ko‘rinmaydi
    expect(screen.getAllByText(/🔒/).length).toBeGreaterThan(0);
  });

  it('dars ekrani klaviatura tugmalarini qabul qiladi', () => {
    const p = { ...createDefaultProfile({ shell: 'pro', nowMs: 5 }), lifeWords: WORDS };
    const store = createAppStore({ storage: memoryStore({ [PROFILE_STORAGE_KEY]: serialize(p) }), ...deps() });
    setAppStore(store);
    render(<App />);
    act(() => store.getState().startLesson(1));
    const first = store.getState().drill!.target[0]!;
    // jsdom da isTrusted=false — dars sintetik hodisani qabul qilmaydi (anti-cheat), shuning uchun store orqali:
    fireEvent.keyDown(window, { key: first });
    expect(store.getState().drill!.pos).toBe(0);
    act(() => store.getState().lessonKey(first, 1));
    expect(store.getState().drill!.pos).toBe(1);
  });
});

describe('Keyboard', () => {
  it('keyingi tugmani yoritadi va yashiriladi', () => {
    let visible = true;
    const { rerender, container } = render(<Keyboard next="f" visible={visible} onToggle={(v) => (visible = v)} />);
    expect(container.querySelector('.key--next')?.getAttribute('data-key')).toBe('f');
    expect(screen.getByText(/chap koʻrsatkich/, { selector: '.kb-hint' })).toBeTruthy();
    fireEvent.click(screen.getByText('Yashirish'));
    expect(visible).toBe(false);
    rerender(<Keyboard next="f" visible={visible} onToggle={(v) => (visible = v)} />);
    expect(screen.getByText('Klaviaturani koʻrsatish')).toBeTruthy();
  });

  it("tutuq (') o‘ng jimjiloq bilan", () => {
    const { container } = render(<Keyboard next="'" visible onToggle={() => undefined} />);
    expect(container.querySelector('.key--next')?.getAttribute('data-key')).toBe("'");
  });
});
