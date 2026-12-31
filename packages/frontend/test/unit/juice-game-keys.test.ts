/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, nextTick, ref, useTemplateRef } from 'vue';
import { useJuiceGameKeys } from '@/composables/use-juice-game-keys.js';
import { makeHotkey } from '@/utility/hotkey.js';

const state = { isCurrentPage: true };
const touch = vi.hoisted(() => ({ isTouchUsing: false }));

vi.mock('@/utility/touch.js', () => touch);

// ゲームは、iframeの代わりにフォーカスできるdivにする(happy-domは、iframeを読み込めないというエラーを出すので)
const GamePage = defineComponent({
	setup() {
		const frameEl = useTemplateRef<HTMLElement>('frameEl');
		return useJuiceGameKeys(frameEl, () => state.isCurrentPage);
	},
	template: `
		<div data-testid="scroll" style="overflow-y: scroll">
			<div data-sticky-container-header-height="50">
				<div data-testid="spacer">
					<div data-testid="stage"><div ref="frameEl" data-testid="game" tabindex="-1" @load="focusFrame"></div></div>
					<div data-testid="info">
						<p data-testid="text">操作</p>
						<button data-testid="button">全画面で遊ぶ</button>
					</div>
				</div>
			</div>
		</div>
	`,
});

// ゲームのページをウィンドウで開いていて、ほかのウィンドウも1つある
const Desktop = defineComponent({
	components: { GamePage },
	setup: () => ({ showOther: ref(true) }),
	template: `
		<main><p data-testid="timeline">タイムライン</p><button data-testid="mainButton">投稿</button></main>
		<div data-juice-mascot-window><div data-testid="gameHeader">ゲーム</div><GamePage/></div>
		<div v-if="showOther" data-juice-mascot-window><p data-testid="other">ほかのウィンドウ</p><button data-testid="close" @click="showOther = false">閉じる</button></div>
	`,
});

// デッキのメインのカラムでゲームを開いている
const Deck = defineComponent({
	components: { GamePage },
	template: `
		<nav><button data-testid="nav">投稿</button></nav>
		<div data-juice-deck-column><div data-testid="mainHeader">ゲーム</div><GamePage/></div>
		<div data-juice-deck-column><p data-testid="timeline">タイムライン</p></div>
	`,
});

// ふつうのページでゲームを開いていて、その上にウィンドウが1つある
const PageWithWindow = defineComponent({
	components: { GamePage },
	setup: () => ({ showOther: ref(true) }),
	template: `
		<main><GamePage/></main>
		<div v-if="showOther" data-juice-mascot-window><p data-testid="other">ほかのウィンドウ</p><button data-testid="close" @click="showOther = false">閉じる</button></div>
	`,
});

// Misskeyのショートカット(boot/main-boot.ts と同じように、documentで受け取る)
let shortcut: ReturnType<typeof vi.fn<(ev: KeyboardEvent) => void>>;
let abort: AbortController;

function setup(component: Parameters<typeof render>[0] = GamePage) {
	const result = render(component);
	const game = result.getByTestId('game');
	const scroll = result.getByTestId('scroll');
	place(scroll, 0, 500);
	place(game, 70, 400);
	return { ...result, game, scroll };
}

function place(el: Element, top: number, bottom: number) {
	vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 300, bottom - top));
}

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = window.document.activeElement ?? window.document.body) {
	const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
	target.dispatchEvent(ev);
	return ev;
}

// 要素を押す(ブラウザと同じように、押すとフォーカスが外れる。mousedownが取り消されたときは、そのまま)
function click(el: HTMLElement, button = 0) {
	el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button }));
	const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button });
	el.dispatchEvent(ev);
	if (!ev.defaultPrevented) {
		if (window.document.activeElement instanceof HTMLElement) window.document.activeElement.blur();
		el.closest('button')?.focus();
	}
	el.click();
	return ev;
}

beforeEach(() => {
	state.isCurrentPage = true;
	touch.isTouchUsing = false;
	shortcut = vi.fn();
	abort = new AbortController();
	window.document.addEventListener('keydown', makeHotkey({ 's|d|n': shortcut }), { signal: abort.signal });
});

afterEach(() => {
	abort.abort();
	cleanup();
	window.document.body.innerHTML = '';
});

describe('ゲームにフォーカスが無いときのキー', () => {
	test.each(['s', 'd', 'S', '1', '/', 'と'])('文字のキー(%s)は、ショートカットにしないで、ゲームにフォーカスを移す', key => {
		const { game } = setup();
		const ev = press(key);
		expect(ev.defaultPrevented).toBe(true);
		expect(shortcut).not.toHaveBeenCalled();
		expect(window.document.activeElement).toBe(game);
	});

	test('ページの中の文字やボタンを押したあとも、同じ', () => {
		const { game, getByTestId } = setup();
		for (const id of ['text', 'button']) {
			click(getByTestId(id));
			expect(window.document.activeElement).not.toBe(game);
			press('s');
			expect(shortcut).not.toHaveBeenCalled();
			expect(window.document.activeElement).toBe(game);
		}
	});

	test('フォーカスがゲームにあるはずなのにキーが届いたら、フォーカスを移し直す', () => {
		// iframeを読み込み終わる前にフォーカスを移すと、こうなることがある
		const { game } = setup();
		game.focus();
		const events: string[] = [];
		for (const type of ['blur', 'focus']) game.addEventListener(type, () => events.push(type));
		press('s', {}, game);
		expect(shortcut).not.toHaveBeenCalled();
		expect(events).toEqual(['blur', 'focus']);
		expect(window.document.activeElement).toBe(game);
	});

	test.each([
		['矢印', 'ArrowDown', {}],
		['スペース', ' ', {}],
		['Tab', 'Tab', {}],
		['Enter', 'Enter', {}],
		['Escape', 'Escape', {}],
		['Shift', 'Shift', { shiftKey: true }],
		['Ctrlと一緒の文字', 'q', { ctrlKey: true }],
		['Commandと一緒の文字', 'q', { metaKey: true }],
		['Altと一緒の文字', 'q', { altKey: true }],
		['変換中の文字', 'q', { isComposing: true }],
	] satisfies [string, string, KeyboardEventInit][])('%sは、取らない', (_, key, init) => {
		const { game } = setup();
		expect(press(key, init).defaultPrevented).toBe(false);
		expect(window.document.activeElement).not.toBe(game);
	});

	test.each(['<input>', '<textarea></textarea>', '<select><option>s</option></select>'])('%s に入力しているときは、何もしない', html => {
		const { game } = setup();
		window.document.body.insertAdjacentHTML('beforeend', html);
		const input = window.document.body.lastElementChild as HTMLElement;
		input.focus();
		expect(press('q').defaultPrevented).toBe(false);
		expect(window.document.activeElement).toBe(input);
		expect(window.document.activeElement).not.toBe(game);
	});

	test('入力欄に、keyの無いkeydown(ブラウザの自動入力が送ることがある)が届いても、エラーにならない', () => {
		setup();
		const input = window.document.createElement('input');
		window.document.body.append(input);
		input.focus();
		expect(() => input.dispatchEvent(new Event('keydown', { bubbles: true }))).not.toThrow();
	});

	test('ノートなどが自分で受け取ったキーは、取らない', () => {
		const { game } = setup();
		const note = window.document.createElement('article');
		note.tabIndex = 0;
		window.document.body.append(note);
		const reply = vi.fn();
		note.addEventListener('keydown', makeHotkey({ 'r': reply }));
		note.focus();
		press('r');
		expect(reply).toHaveBeenCalledOnce();
		expect(window.document.activeElement).toBe(note);
		expect(window.document.activeElement).not.toBe(game);
	});

	test('スクロールしてゲームが見えなくなっているときは、ショートカットを使える', () => {
		const { game } = setup();
		// 下の端が、上に固定されているヘッダー(高さ50)の裏にある
		place(game, -300, 45);
		press('s');
		expect(shortcut).toHaveBeenCalledOnce();
		expect(window.document.activeElement).not.toBe(game);

		// 下の端だけ見えている
		place(game, -280, 65);
		press('d');
		expect(shortcut).toHaveBeenCalledOnce();
		expect(window.document.activeElement).toBe(game);
	});

	test('上にほかのページが重なっているときは、ショートカットを使える', () => {
		const { game } = setup();
		state.isCurrentPage = false;
		press('s');
		expect(shortcut).toHaveBeenCalledOnce();
		expect(window.document.activeElement).not.toBe(game);
	});

	test('ほかのページへ移ったら、ショートカットを使える。戻ってきたら、またゲームのもの', async () => {
		const show = ref(true);
		setup(defineComponent({
			components: { GamePage },
			setup: () => ({ show }),
			template: '<KeepAlive><GamePage v-if="show"/></KeepAlive>',
		}));
		show.value = false;
		await nextTick();
		press('s');
		expect(shortcut).toHaveBeenCalledTimes(1);

		show.value = true;
		await nextTick();
		press('d');
		expect(shortcut).toHaveBeenCalledTimes(1);
	});

	test('ページが無くなったら、受け取るのをやめる(KeepAliveの外で使われたときも)', () => {
		const targets = [window.document, window.document.documentElement];
		const added = targets.map(target => vi.spyOn(target, 'addEventListener'));
		const removed = targets.map(target => vi.spyOn(target, 'removeEventListener'));
		const { unmount } = setup();
		expect(added.map(spy => spy.mock.calls.length)).toEqual([3, 1]);
		unmount();
		expect(removed.map(spy => spy.mock.calls)).toEqual(added.map(spy => spy.mock.calls));
	});
});

describe('読み込み終わったとき', () => {
	test('ゲームにフォーカスを移す', () => {
		const { game } = setup();
		game.dispatchEvent(new Event('load'));
		expect(window.document.activeElement).toBe(game);
	});

	test('文字を入力しているところからは、フォーカスを取らない', () => {
		const { game } = setup();
		const input = window.document.createElement('textarea');
		window.document.body.append(input);
		input.focus();
		game.dispatchEvent(new Event('load'));
		expect(window.document.activeElement).toBe(input);
	});
});

describe('ウィンドウとデッキのカラム', () => {
	test('ウィンドウで開いたゲームは、開いたあとか、そのウィンドウを押したあとだけ、キーを受け取る', () => {
		const { game, getByTestId } = setup(Desktop);
		press('s');
		expect(shortcut).not.toHaveBeenCalled();
		expect(window.document.activeElement).toBe(game);

		for (const id of ['timeline', 'mainButton', 'other']) {
			click(getByTestId(id));
			shortcut.mockClear();
			press(id === 'mainButton' ? 'd' : id === 'other' ? 'n' : 's');
			expect(shortcut).toHaveBeenCalledOnce();
			expect(window.document.activeElement).not.toBe(game);
		}

		shortcut.mockClear();
		for (const id of ['gameHeader', 'text']) {
			click(getByTestId(id));
			press('s');
			expect(shortcut).not.toHaveBeenCalled();
			expect(window.document.activeElement).toBe(game);
			game.blur();
		}
	});

	test('デッキのカラムで開いたゲームも、ほかのカラムやメニューを操作している間は、キーを受け取らない', () => {
		const { game, getByTestId } = setup(Deck);
		for (const [id, key] of [['timeline', 's'], ['nav', 'd']]) {
			click(getByTestId(id));
			shortcut.mockClear();
			press(key);
			expect(shortcut).toHaveBeenCalledOnce();
			expect(window.document.activeElement).not.toBe(game);
		}
		click(getByTestId('mainHeader'));
		shortcut.mockClear();
		press('n');
		expect(shortcut).not.toHaveBeenCalled();
		expect(window.document.activeElement).toBe(game);
	});

	test('ダイアログ・メニュー・マスコットは、場所として数えない(その前にいた場所のまま)', () => {
		const { game, getByTestId } = setup(PageWithWindow);
		window.document.body.insertAdjacentHTML('beforeend', `
			<div><div class="_modalBg" id="bg"></div><div><button id="ok">OK</button></div></div>
			<div role="menu"><button id="item">コピー</button></div>
			<div data-juice-mascots><img id="mascot"></div>
		`);
		click(getByTestId('other'));
		for (const [id, key] of [['bg', 's'], ['ok', 'd'], ['item', 'n'], ['mascot', 's']]) {
			const el = window.document.getElementById(id) as HTMLElement;
			click(el);
			el.blur();
			shortcut.mockClear();
			press(key);
			expect(shortcut).toHaveBeenCalledOnce();
			expect(window.document.activeElement).not.toBe(game);
		}
	});

	test('Tabでほかの場所へ移ったあとも、同じように見分ける', () => {
		const { getByTestId } = setup(Desktop);
		getByTestId('mainButton').focus();
		press('s');
		expect(shortcut).toHaveBeenCalledOnce();
		getByTestId('button').focus();
		press('d');
		expect(shortcut).toHaveBeenCalledOnce();
	});

	test('最小化しているときは、ショートカットを使える', () => {
		const { game, scroll, getByTestId } = setup(Desktop);
		click(getByTestId('gameHeader'));
		// 最小化すると、中身の高さが0になる(スクロールした位置はそのまま)
		place(scroll, 100, 100);
		place(game, 0, 380);
		press('s');
		expect(shortcut).toHaveBeenCalledOnce();
		expect(window.document.activeElement).not.toBe(game);
	});

	test('ふつうのページのゲームは、上に開いたウィンドウを操作している間だけ、キーを受け取らない', async () => {
		const { game, getByTestId } = setup(PageWithWindow);
		click(getByTestId('other'));
		press('s');
		expect(shortcut).toHaveBeenCalledOnce();

		click(getByTestId('close'));
		await nextTick();
		press('d');
		expect(shortcut).toHaveBeenCalledOnce();
		expect(window.document.activeElement).toBe(game);
	});
});

describe('ゲームのまわりの余白', () => {
	test.each(['stage', 'spacer'])('余白(%s)を押しても、ゲームからフォーカスが外れない', id => {
		const { game, getByTestId } = setup();
		game.focus();
		expect(click(getByTestId(id)).defaultPrevented).toBe(true);
		expect(window.document.activeElement).toBe(game);
	});

	test('ゲームにフォーカスが無いときは、ふだんどおり(文字のキーを押すと、ゲームに戻る)', () => {
		const { game, getByTestId } = setup();
		getByTestId('button').focus();
		expect(click(getByTestId('stage')).defaultPrevented).toBe(false);
		expect(window.document.activeElement).not.toBe(game);
		press('s');
		expect(shortcut).not.toHaveBeenCalled();
		expect(window.document.activeElement).toBe(game);
	});

	test('指で押したときは、ふだんどおり', () => {
		const { game, getByTestId } = setup();
		touch.isTouchUsing = true;
		game.focus();
		expect(click(getByTestId('stage')).defaultPrevented).toBe(false);
	});

	test('スクロールしてゲームが見えなくなっているときは、ふだんどおり', () => {
		const { game, getByTestId } = setup();
		game.focus();
		place(game, -400, -20);
		expect(click(getByTestId('spacer')).defaultPrevented).toBe(false);
	});

	test('文字・ボタン・スクロールする要素(スクロールバー)と、左ボタンではないときは、ふだんどおり', () => {
		const { game, getByTestId } = setup();
		for (const id of ['text', 'info', 'button', 'scroll']) {
			game.focus();
			expect(click(getByTestId(id)).defaultPrevented).toBe(false);
		}
		game.focus();
		expect(click(getByTestId('stage'), 2).defaultPrevented).toBe(false);
	});
});
