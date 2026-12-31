<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: サーバーに置いたHTMLのゲームを遊ぶページ -->
<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 900px;">
		<MkResult v-if="failed" type="error"/>
		<MkLoading v-else-if="game === undefined || initialStorage === undefined"/>
		<MkResult v-else-if="game === null" type="notFound"/>
		<div v-else class="_gaps">
			<div :class="$style.stage">
				<!--
					ゲームのファイルはサーバーがCSPのsandboxで配るので、直接開かれてもopaque originで動く。
					iframeにもsandboxを付けて、allow-same-originは付けない(Misskeyのログインの情報を読めないようにする)
				-->
				<iframe
					ref="frameEl"
					:src="game.entryUrl"
					:name="frameName"
					:title="game.title"
					:class="$style.frame"
					:style="{ aspectRatio: `${game.width} / ${game.height}`, '--juiceGameRatio': game.width / game.height }"
					sandbox="allow-scripts allow-pointer-lock"
					allow="gamepad; fullscreen; autoplay"
					referrerpolicy="no-referrer"
					@load="focusGame"
				></iframe>
			</div>
			<div v-if="canFullscreen" :class="$style.actions">
				<MkButton rounded @click="openFullscreen"><i class="ti ti-maximize"></i> {{ i18n.ts._juiceGames.fullscreen }}</MkButton>
			</div>
			<div class="_panel _gaps_s" :class="$style.info">
				<div :class="$style.title">{{ game.title }}</div>
				<I18n v-if="game.authors.length > 0" :src="i18n.ts._juiceGames.credit" tag="div">
					<template #name>
						<template v-for="(author, i) in game.authors" :key="i">
							<span v-if="i > 0">, </span>
							<MkA v-if="author.acct != null" :to="`/${author.acct}`" class="_link">{{ author.name }}</MkA>
							<a v-else-if="author.url != null" :href="author.url" target="_blank" rel="noopener noreferrer" class="_link">{{ author.name }}</a>
							<span v-else>{{ author.name }}</span>
						</template>
					</template>
				</I18n>
				<div v-if="game.description != null" :class="$style.description">{{ game.description }}</div>
				<div v-if="game.controls.length > 0" class="_gaps_s">
					<div :class="$style.subTitle"><i class="ti ti-keyboard"></i> {{ i18n.ts._juiceGames.controls }}</div>
					<table :class="$style.controls">
						<tbody>
							<tr v-for="(control, i) in game.controls" :key="i">
								<th scope="row"><kbd :class="$style.keys">{{ control.keys }}</kbd></th>
								<td>{{ control.action }}</td>
							</tr>
						</tbody>
					</table>
				</div>
				<div v-if="!canSave" :class="$style.note"><i class="ti ti-info-circle"></i> {{ $i == null ? i18n.ts._juiceGames.noSaveSignIn : i18n.ts._juiceGames.noSave }}</div>
				<div v-else-if="saveTooLarge" :class="$style.warn"><i class="ti ti-alert-triangle"></i> {{ i18n.ts._juiceGames.saveTooLarge }}</div>
			</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, onActivated, onDeactivated, onUnmounted, ref, useTemplateRef } from 'vue';
import type { JuiceGame, JuiceGameStorage } from '@/utility/juice-games.js';
import MkButton from '@/components/MkButton.vue';
import { useJuiceGameKeys } from '@/composables/use-juice-game-keys.js';
import { definePage } from '@/page.js';
import { i18n } from '@/i18n.js';
import { $i } from '@/i.js';
import { useRouter } from '@/router.js';
import {
	fetchJuiceGames,
	JUICE_GAME_STORAGE_MAX_BASES,
	JUICE_GAME_STORAGE_MESSAGE_TYPE,
	JUICE_GAME_STORAGE_NAME_PREFIX,
	chooseJuiceGameStorage,
	clearPendingJuiceGameStorage,
	digestJuiceGameStorage,
	loadJuiceGameStorage,
	readPendingJuiceGameStorage,
	sanitizeJuiceGameStorage,
	saveJuiceGameStorage,
	serializeJuiceGameStorage,
	writePendingJuiceGameStorage,
} from '@/utility/juice-games.js';

const props = defineProps<{
	slug: string;
}>();

const router = useRouter();

// undefined: 読み込み中、null: 見つからない
const game = ref<JuiceGame | null | undefined>(undefined);
const failed = ref(false);
const frameEl = useTemplateRef('frameEl');

// iPhoneのSafariなど、video以外の要素を全画面にできないブラウザでは、ボタンを出さない
const canFullscreen = window.document.fullscreenEnabled && typeof HTMLIFrameElement.prototype.requestFullscreen === 'function';

fetchJuiceGames().then(games => {
	game.value = games.find(g => g.slug === props.slug) ?? null;
}).catch(() => {
	failed.value = true;
});

//#region 保存データ
// undefined: 読み込み中、null: 保存しない(ログインしていない・読めなかった)
const initialStorage = ref<JuiceGameStorage | null | undefined>(undefined);
const canSave = computed(() => initialStorage.value != null);
// ゲームの保存データが大きすぎて、保存できていない
const saveTooLarge = ref(false);

// ゲームの中の juice-game-storage.js は、nameがこの形のときだけ、localStorageの中身をこのページへ送る。
// 保存してある中身を読み終えてから(loadStorage)決める
const frameName = ref<string | undefined>(undefined);

// ゲームは信用しないコードなので、続けてたくさん送られても重くならないよう、調べて控えを書くのはこの間隔で最後の1つだけにする
const PROCESS_DELAY = 300;
// 最後に書かれてから、レジストリへ保存するまでの時間
const SAVE_DELAY = 2000;
// ずっと書き続けるゲームでも、レジストリへ保存するのはこの間隔まで(その間の分は、このブラウザの控えに入っている)
const SAVE_MIN_INTERVAL = 10 * 1000;
// 保存に失敗し続けているときに、広げる間隔の上限
const SAVE_MAX_RETRY_INTERVAL = 5 * 60 * 1000;

// ゲームから届いて、まだ調べていない中身
let received: { data: unknown } | null = null;
let processTimer: number | null = null;
// ゲームから最後に受け取った中身(レジストリに入れる形)
let latestJson: string | null = null;
// レジストリに入っているとわかっている中身
let savedJson: string | null = null;
// このブラウザが「レジストリに入っている(かもしれない)」と知っている中身の印(utility/juice-games.tsのPendingJuiceGameStorageを見る)。
// 先頭は、読み込んだ(保存し終わった)中身。その後ろは、送ったけれど届いたかわからない中身
let bases: string[] = [];
let saveTimer: number | null = null;
let lastSaveAt = 0;
let failures = 0;
let inFlight = 0;
// いちばん最後に送って、まだ返事が来ていない保存(中身と、ページが閉じても送りきれる形(keepalive)で送ったか)。返事が来たらnullに戻す
let sending: { json: string; keepalive: boolean } | null = null;
// 保存を2つ同時に送った(届く順番が入れ替わったかもしれない)
let overlapped = false;
// このページがもう使われない。保存できなかった分は、このブラウザの控えに残っていて、次に開いたときに送られる
let disposed = false;
// 何回目の読み込みか(あとから読み込みを始めたら、前の読み込みの結果は使わない)
let loadCount = 0;
// ほかのページへ移っていた。戻ってきたら、保存してある中身を読み直す
let wasDeactivated = false;

// 保存してある中身を読んで、ゲームを始められるようにする。
// 最初に開いたときと、ほかのページから戻ってきたときに呼ぶ(離れている間に、ほかの端末で進めているかもしれないので、読み直す)
function loadStorage() {
	const count = ++loadCount;
	saveTooLarge.value = false;
	frameName.value = undefined;
	if ($i == null) {
		initialStorage.value = null;
		return;
	}
	// 読み終えるまで、ゲームは出さない
	initialStorage.value = undefined;
	loadJuiceGameStorage(props.slug).then(saved => {
		if (count !== loadCount) return;
		const pending = readPendingJuiceGameStorage(props.slug);
		savedJson = saved.json;
		bases = [digestJuiceGameStorage(saved.json)];
		let storage = saved.storage;
		if (pending != null && chooseJuiceGameStorage(saved.json, pending) === 'pending') {
			// このブラウザからの保存が、届ききっていなかった。控えのほうを使って、保存し直す
			storage = pending.storage;
			latestJson = pending.json;
			writePending();
			scheduleSave();
		} else {
			// 控えが無い・同じ中身・ほかの端末で進められている(レジストリのほうが新しい)
			latestJson = saved.json;
			clearPendingJuiceGameStorage(props.slug);
		}
		frameName.value = JUICE_GAME_STORAGE_NAME_PREFIX + latestJson;
		initialStorage.value = storage;
	}).catch(() => {
		if (count !== loadCount) return;
		// 読めなかったときに空で上書きしないよう、保存はしない
		initialStorage.value = null;
	});
}

loadStorage();

function writePending() {
	if (latestJson != null) writePendingJuiceGameStorage(props.slug, { json: latestJson, bases });
}

function processReceived() {
	if (processTimer != null) {
		window.clearTimeout(processTimer);
		processTimer = null;
	}
	if (received == null) return;
	const data = received.data;
	received = null;
	const storage = sanitizeJuiceGameStorage(data);
	const json = storage == null ? null : serializeJuiceGameStorage(storage);
	// 大きすぎる(または形のおかしい)中身は保存しない。前に受け取った中身のままにして、保存できていないことを知らせる
	saveTooLarge.value = json == null;
	if (json == null || json === latestJson) return;
	latestJson = json;
	// レジストリへ保存し終わるまでの控えを、このブラウザに置いておく
	writePending();
	scheduleSave();
}

function scheduleSave() {
	if (disposed || saveTimer != null || inFlight > 0) return;
	if (latestJson == null || latestJson === savedJson) return;
	// 失敗が続いているときは、間隔を広げる
	const interval = Math.min(SAVE_MIN_INTERVAL * (2 ** failures), SAVE_MAX_RETRY_INTERVAL);
	const wait = Math.max(failures > 0 ? 0 : SAVE_DELAY, lastSaveAt + interval - Date.now());
	saveTimer = window.setTimeout(() => {
		saveTimer = null;
		save(false);
	}, wait);
}

function save(keepalive: boolean) {
	if (latestJson == null || latestJson === savedJson) return;
	const json = latestJson;
	// 同じ中身をいま送っている最中なら、重ねて送らない(タブを閉じるときは、visibilitychangeとpagehideの両方が来る)。
	// ふつうに送っている最中のものは、ページが閉じると届かないことがあるので、閉じるときにはもう一度送る
	if (sending != null && sending.json === json && (sending.keepalive || !keepalive)) return;
	const sent = { json, keepalive };
	sending = sent;
	// 送った中身は、届いたかどうかがわからなくても「レジストリに入っているかもしれない中身」として覚えておく
	const digest = digestJuiceGameStorage(json);
	if (!bases.includes(digest)) {
		bases = [bases[0], ...[...bases.slice(1), digest].slice(1 - JUICE_GAME_STORAGE_MAX_BASES)];
		writePending();
	}
	if (inFlight > 0) overlapped = true;
	inFlight++;
	lastSaveAt = Date.now();
	saveJuiceGameStorage(props.slug, json, keepalive).then(() => true, () => false).then(ok => {
		inFlight--;
		if (sending === sent) sending = null;
		if (!ok) {
			// 少し待ってから、もう一度送る
			failures++;
		} else {
			failures = 0;
			if (!overlapped) {
				savedJson = json;
				bases = [digest];
				// 保存している間に新しい中身が来ていたら、控えは残る(印だけ新しくする)
				clearPendingJuiceGameStorage(props.slug, json);
				if (latestJson !== json) writePending();
			}
		}
		if (inFlight === 0) {
			if (overlapped) {
				// 届く順番が入れ替わって、古いほうが残ったかもしれないので、今の中身をもう一度送る
				overlapped = false;
				savedJson = null;
			}
			if (!disposed) {
				scheduleSave();
			} else if (ok) {
				// このページがもう無いときは、送っている間に来ていた分を、続けて1回だけ送る(それも届かなければ、このブラウザの控えに任せる)
				save(false);
			}
		}
	});
}

// まだ保存していない分を、すぐ保存する。
// keepalive: ページが閉じても送りきれるようにする(タブを閉じる・再読み込みする・ほかのアプリに切り替えるとき)
function flushSave(keepalive = false) {
	processReceived();
	if (saveTimer != null) {
		window.clearTimeout(saveTimer);
		saveTimer = null;
	}
	// 送っている途中のものがあれば、それが終わったあとに続けて送られる。ページが閉じるときは、待たずに送る
	if (inFlight > 0 && !keepalive) return;
	save(keepalive);
}

function onMessage(ev: MessageEvent) {
	if (!canSave.value) return;
	// ゲームのiframeから来たものだけ受け取る(ゲームはopaque originなので、originではなく送り元のwindowで確かめる)
	const source = frameEl.value?.contentWindow;
	if (source == null || ev.source !== source) return;
	const data: unknown = ev.data;
	if (data == null || typeof data !== 'object' || !('type' in data) || data.type !== JUICE_GAME_STORAGE_MESSAGE_TYPE || !('data' in data)) return;
	// ここでは受け取ったものを覚えるだけにする
	received = { data: data.data };
	processTimer ??= window.setTimeout(processReceived, PROCESS_DELAY);
}

function onVisibilityChange() {
	if (window.document.visibilityState === 'hidden') flushSave(true);
}

function onPageHide() {
	flushSave(true);
}

window.addEventListener('message', onMessage);
window.document.addEventListener('visibilitychange', onVisibilityChange);
window.addEventListener('pagehide', onPageHide);

// ほかのページへ移ると、このページはKeepAliveで取っておかれる。そのとき、iframeはいったん外れるので、
// 戻ってきたときにゲームは最初から読み込み直される。
// 離れている間に、ほかの端末で進めているかもしれないので、戻ってきたら保存してある中身を読み直してから、ゲームを始める。
// (読み直さないと、ここに残っている古い中身でゲームが始まって、次の保存で、ほかの端末での続きを上書きしてしまう)
onDeactivated(() => {
	// まだ保存していない分を、すぐ保存する
	flushSave();
	wasDeactivated = true;
	// 読み込みの途中だったら、その結果は使わない
	loadCount++;
	// 戻ってくるまで、ゲームは外しておく(ログインしていないときは保存が無いので、そのままにする)
	if ($i != null) initialStorage.value = undefined;
});

onActivated(() => {
	// 読み込み直されたゲームに、もう一度フォーカスを移す
	focusedOnce = false;
	if (wasDeactivated) {
		wasDeactivated = false;
		loadStorage();
	}
});

onUnmounted(() => {
	window.removeEventListener('message', onMessage);
	window.document.removeEventListener('visibilitychange', onVisibilityChange);
	window.removeEventListener('pagehide', onPageHide);
	// ページを離れるときは、まだ保存していない分をすぐ保存する
	flushSave();
	disposed = true;
});
//#endregion

// ゲームにフォーカスが無いときに押した操作のキーが、Misskeyのショートカットにならないようにする
const { focusFrame } = useJuiceGameKeys(frameEl, () => router.current.props.get('slug') === props.slug);

let focusedOnce = false;

function focusGame() {
	// キーボードで遊べるように、最初に読み込めたときだけゲームにフォーカスを移す(ゲームの中で読み込み直しても、フォーカスを奪わない)
	if (focusedOnce) return;
	focusedOnce = true;
	focusFrame();
}

function openFullscreen() {
	const el = frameEl.value;
	if (el == null || typeof el.requestFullscreen !== 'function') return;
	el.requestFullscreen().then(focusFrame).catch(() => {});
}

definePage(() => ({
	title: game.value?.title ?? 'Misskey Games',
	icon: 'ti ti-device-gamepad',
}));
</script>

<style lang="scss" module>
.stage {
	display: flex;
	justify-content: center;
}

.frame {
	display: block;
	// 縦長の画面でもはみ出さないように、高さを画面の75%までにして、それに合わせて幅も縮める
	width: min(100%, calc(75dvh * var(--juiceGameRatio)));
	border: none;
	border-radius: var(--MI-radius);
	// ゲームの周りの余白。明るいテーマでも黒にする
	background: #000;

	&:fullscreen {
		width: 100%;
		height: 100%;
		border-radius: 0;
	}
}

.actions {
	display: flex;
	justify-content: center;
}

.info {
	padding: 16px;
}

.title {
	font-weight: bold;
	font-size: 1.1em;
}

.description {
	white-space: pre-wrap;
}

.subTitle {
	font-weight: bold;
}

.controls {
	// 親が縦に並べるレイアウトなので、横いっぱいに伸びないよう中身の幅にする
	align-self: flex-start;
	border-collapse: collapse;

	th, td {
		padding: 4px 12px 4px 0;
		text-align: left;
		vertical-align: top;
	}

	th {
		font-weight: normal;
		white-space: nowrap;
	}
}

.keys {
	display: inline-block;
	padding: 1px 6px;
	border: solid 1px var(--MI_THEME-divider);
	border-radius: 4px;
	background: var(--MI_THEME-bg);
	font-family: inherit;
	font-size: 0.9em;
}

.note {
	font-size: 0.85em;
	opacity: 0.7;
}

.warn {
	font-size: 0.85em;
	color: var(--MI_THEME-warn);
}
</style>
