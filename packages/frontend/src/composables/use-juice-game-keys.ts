/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: ゲームのページ(pages/juice-game.vue)で、ゲームの操作のキーが、Misskeyのショートカットに取られないようにする。
// ゲームはiframeの中で動くので、ゲームにフォーカスが無いとき(読み込んでいる間や、ゲームの外を押したあと)のキーは、
// ゲームではなくMisskeyに届く。そのままだと、移動のつもりで押した「s」で検索のページが開いたり、「d」でダークモードが切り替わったりする

import { onActivated, onDeactivated, onMounted, onUnmounted } from 'vue';
import type { Ref } from 'vue';
import { getScrollContainer, getStickyTop } from '@@/js/scroll.js';
import { isTouchUsing } from '@/utility/touch.js';

// 画面の中の区切り(components/MkWindow.vue のウィンドウか、ui/deck/column.vue のデッキのカラム)。どちらの中でもなければnull
function getPane(el: Element): Element | null {
	return el.closest('[data-juice-mascot-window], [data-juice-deck-column]');
}

// ゲームの操作かもしれないキー(文字のキー)か。
// 矢印・スペース・Enterなどは、ページのスクロールやボタンを押すのに使うので、ブラウザに任せる
function isCharacterKey(ev: KeyboardEvent): boolean {
	return ev.key.length === 1 && ev.key !== ' ' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.isComposing;
}

function isEditable(target: EventTarget | null): boolean {
	return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select') != null);
}

// ゲームが少しでも見えているか(ウィンドウを最小化しているときや、スクロールして見えなくなっているときはfalse)
function isInView(frame: HTMLElement): boolean {
	const container = getScrollContainer(frame);
	if (container == null) return true;
	const frameRect = frame.getBoundingClientRect();
	const containerRect = container.getBoundingClientRect();
	// 上に固定されているヘッダーの裏は、見えない
	const viewTop = containerRect.top + getStickyTop(frame, container);
	return Math.min(frameRect.bottom, containerRect.bottom) > Math.max(frameRect.top, viewTop);
}

/**
 * @param frameEl ゲームのiframe
 * @param isCurrentPage このページが、いま開いているページか(ページを重ねて表示する設定では、下になったページも残っている)
 */
export function useJuiceGameKeys(frameEl: Readonly<Ref<HTMLElement | null>>, isCurrentPage: () => boolean): {
	/** ゲームにフォーカスを移す */
	focusFrame: () => void;
} {
	// 最後に操作した(押した・フォーカスが移った)場所の区切り。どの区切りの中でもなければnull。
	// ページを開いてから、まだ何も操作していなければundefined
	let lastPane: Element | null | undefined;

	function onInteract(ev: Event) {
		if (!(ev.target instanceof Element)) return;
		// ダイアログ(裏を_modalBgで覆うもの)・メニュー・マスコットは、場所として数えない(そのあとも、その前にいた場所のままにする)
		if (ev.target.closest(':has(> ._modalBg), [role="menu"], [data-juice-mascots]') != null) return;
		lastPane = getPane(ev.target);
	}

	function focusFrame() {
		const frame = frameEl.value;
		// 文字を入力しているところ(ほかのウィンドウなど)からは、フォーカスを取らない
		if (frame == null || isEditable(window.document.activeElement)) return;
		// iframeを読み込み終わる前にフォーカスを移すと、読み込んだあと、activeElementはiframeのままなのに、キーはMisskeyに届くことがある。
		// そのときはfocus()だけでは何も起きないので、いったん外してから移し直す
		if (window.document.activeElement === frame) frame.blur();
		frame.focus({ preventScroll: true });
	}

	// ゲームの外に届いたキーを、ゲームのものとして扱うか。
	// ほかのウィンドウやカラムを操作しているときは、ふだんどおりショートカットを使えるようにする
	function ownsKeyboard(frame: HTMLElement): boolean {
		if (!isCurrentPage() || !isInView(frame)) return false;
		// まだ何も操作していないか、操作していた場所が無くなった(ウィンドウを閉じたなど)
		if (lastPane === undefined || lastPane?.isConnected === false) return true;
		return lastPane === getPane(frame);
	}

	function onKeydown(ev: KeyboardEvent) {
		const frame = frameEl.value;
		if (frame == null || ev.defaultPrevented || isEditable(ev.target) || !isCharacterKey(ev) || !ownsKeyboard(frame)) return;
		ev.preventDefault();
		ev.stopPropagation();
		// 押し続けた分と、次に押した分からは、ゲームに届く
		focusFrame();
	}

	// ゲームのまわりの余白を押しただけでは、ゲームからフォーカスを外さない(押し続けているキーの操作が途切れないように)。
	// 指で押したときは、画面のキーボードを閉じようとしたのかもしれないので、そのままにする
	function onMousedown(ev: MouseEvent) {
		const frame = frameEl.value;
		if (frame == null || window.document.activeElement !== frame || isTouchUsing) return;
		if (ev.defaultPrevented || ev.button !== 0 || !(ev.target instanceof Element) || !isInView(frame)) return;
		// 余白を押すと、ゲームを囲んでいる要素がtargetになる(文字やボタンを押したときは、ゲームを囲んでいない要素になる)。
		// スクロールする要素そのものは、スクロールバーを押したのかもしれないので除く
		const container = getScrollContainer(frame);
		if (container == null || ev.target === container || !container.contains(ev.target) || !ev.target.contains(frame)) return;
		ev.preventDefault();
	}

	function listen() {
		lastPane = undefined;
		window.document.addEventListener('pointerdown', onInteract, { capture: true });
		window.document.addEventListener('focusin', onInteract, { capture: true });
		window.document.addEventListener('mousedown', onMousedown);
		// ノートやメニューなどが自分で受け取るキーはそのままにして、Misskeyのショートカット(documentで受け取る)より先に動くように、html要素で受け取る
		window.document.documentElement.addEventListener('keydown', onKeydown);
	}

	function unlisten() {
		window.document.removeEventListener('pointerdown', onInteract, { capture: true });
		window.document.removeEventListener('focusin', onInteract, { capture: true });
		window.document.removeEventListener('mousedown', onMousedown);
		window.document.documentElement.removeEventListener('keydown', onKeydown);
	}

	// ほかのページへ移ると、このページはKeepAliveで取っておかれる(その間は、キーを受け取らない)
	onMounted(listen);
	onActivated(listen);
	onDeactivated(unlisten);
	onUnmounted(unlisten);

	return { focusFrame };
}
