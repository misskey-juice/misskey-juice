/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
//@ts-check

// JUICE: Misskey Gamesで遊ぶ、サーバーに置いたHTMLのゲームの中で動くスクリプト。
// ゲームはopaque originで動くので、localStorageが使えない。
// そこで、ゲームの中のlocalStorageを、中身を親のページ(Misskey)へ送るだけのものに差し替える。
// 親のページが、ログインしている人のレジストリに保存する。
// 前に保存した値は、親のページがiframeのname属性に入れて渡す(ゲームが最初に読むときに、すぐ読めるように)。
// 書かれるたびに、このフレームのnameも今の中身にしておく。
// ゲームがフレームの中で読み込み直されたり、別のHTMLへ移ったりしても、続きから始められる。
(() => {
	const NAME_PREFIX = 'juice-game-storage:';
	const MESSAGE_TYPE = 'juice-game:storage';

	/** @type {Map<string, string>} */
	const data = new Map();
	let enabled = false;

	try {
		if (typeof window.name === 'string' && window.name.startsWith(NAME_PREFIX)) {
			enabled = true;
			const initial = JSON.parse(window.name.slice(NAME_PREFIX.length));
			if (initial != null && typeof initial === 'object' && !Array.isArray(initial)) {
				for (const [key, value] of Object.entries(initial)) {
					if (typeof value === 'string') data.set(key, value);
				}
			}
		}
	} catch {
		// 読めなかったときは、空から始める
	}

	let queued = false;

	// 書かれたらすぐ親のページへ送る(同じタイミングでまとめて書かれた分は1回にまとめる)。
	// 待ってから送ると、ページを離れてiframeが外されたときに届かない。保存の間引きは親のページでする
	function scheduleSave() {
		if (!enabled || queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			const snapshot = Object.fromEntries(data);
			try {
				window.name = NAME_PREFIX + JSON.stringify(snapshot);
			} catch {
				// nameに入れられなくても、親のページへは送る
			}
			window.parent.postMessage({ type: MESSAGE_TYPE, data: snapshot }, '*');
		});
	}

	// 本物と同じく、メソッドはプロトタイプ側に置く(Object.keys(localStorage) には、保存した名前だけが出るように)
	const methods = {
		get length() {
			return data.size;
		},
		/** @param {number} index */
		key(index) {
			return [...data.keys()][index] ?? null;
		},
		/** @param {string} key */
		getItem(key) {
			const value = data.get(String(key));
			return value === undefined ? null : value;
		},
		/** @param {string} key @param {string} value */
		setItem(key, value) {
			data.set(String(key), String(value));
			scheduleSave();
		},
		/** @param {string} key */
		removeItem(key) {
			data.delete(String(key));
			scheduleSave();
		},
		clear() {
			data.clear();
			scheduleSave();
		},
	};

	// localStorage.best = 5 や delete localStorage.best、Object.keys(localStorage) のような書き方も、同じ中身につなぐ。
	// (つながないと、その場では読めるのに保存されず、次に開いたときに消えている)
	const storage = new Proxy(Object.create(methods), {
		get(target, prop, receiver) {
			// lengthやメソッドなど、元からあるものが先(本物と同じ)
			if (typeof prop !== 'string' || prop in target) return Reflect.get(target, prop, receiver);
			return data.get(prop);
		},
		set(target, prop, value) {
			if (typeof prop !== 'string') return false;
			data.set(prop, String(value));
			scheduleSave();
			return true;
		},
		defineProperty(target, prop, descriptor) {
			if (typeof prop !== 'string' || !('value' in descriptor)) return false;
			data.set(prop, String(descriptor.value));
			scheduleSave();
			return true;
		},
		deleteProperty(target, prop) {
			if (typeof prop === 'string' && data.delete(prop)) scheduleSave();
			return true;
		},
		has(target, prop) {
			return prop in target || (typeof prop === 'string' && data.has(prop));
		},
		ownKeys() {
			return [...data.keys()];
		},
		getOwnPropertyDescriptor(target, prop) {
			const value = typeof prop === 'string' ? data.get(prop) : undefined;
			return value === undefined ? undefined : { value, writable: true, enumerable: true, configurable: true };
		},
	});

	try {
		Object.defineProperty(window, 'localStorage', {
			configurable: true,
			enumerable: true,
			get: () => storage,
		});
	} catch {
		// 差し替えられないブラウザでは、今までどおり保存できないだけにする
	}
})();
