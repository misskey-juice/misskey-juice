<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<component :is="prefer.s.enablePullToRefresh ? MkPullToRefresh : 'div'" :data-juice-refresh-hotkey="props.refreshHotkey ? refreshHotkeyId : null" :refresher="() => reloadTimeline()">
	<MkLoading v-if="paginator.fetching.value"/>

	<MkError v-else-if="paginator.error.value" @retry="paginator.init()"/>

	<div v-else-if="paginator.items.value.length === 0" key="_empty_">
		<slot name="empty"><MkResult type="empty" :text="i18n.ts.noNotes"/></slot>
	</div>

	<div v-else ref="rootEl">
		<div v-if="paginator.queuedAheadItemsCount.value > 0" :class="$style.new">
			<div :class="$style.newBg1"></div>
			<div :class="$style.newBg2"></div>
			<button class="_button" :class="$style.newButton" @click="releaseQueue()"><i class="ti ti-circle-arrow-up"></i> {{ i18n.ts.newNote }}</button>
		</div>
		<!-- JUICE: 「.」キーで新着を取りに行っている間の表示。ノートの位置が動かないよう、高さ0の枠から浮かせて重ねる -->
		<Transition
			:enterActiveClass="prefer.s.animation ? $style.transition_refreshing_enterActive : ''"
			:leaveActiveClass="prefer.s.animation ? $style.transition_refreshing_leaveActive : ''"
			:enterFromClass="prefer.s.animation ? $style.transition_refreshing_enterFrom : ''"
			:leaveToClass="prefer.s.animation ? $style.transition_refreshing_leaveTo : ''"
		>
			<div v-if="refreshing" :class="$style.refreshing">
				<div :class="$style.refreshingBody"><MkLoading :em="true"/></div>
			</div>
		</Transition>
		<!-- JUICE: 上の表示の読み上げ用。role="status"は中身が変わったときに読まれるので、要素は置いたままにして文言だけ切り替える -->
		<div v-if="props.refreshHotkey" :class="$style.refreshingStatus" role="status">{{ refreshing ? i18n.ts.refreshing : '' }}</div>
		<component
			:is="prefer.s.animation ? TransitionGroup : 'div'"
			:class="[$style.notes, props.pixelfedMode && $style.pixelfedFeed]"
			:enterActiveClass="$style.transition_x_enterActive"
			:leaveActiveClass="$style.transition_x_leaveActive"
			:enterFromClass="$style.transition_x_enterFrom"
			:leaveToClass="$style.transition_x_leaveTo"
			:moveClass="$style.transition_x_move"
			tag="div"
		>
			<template v-for="(note, i) in paginator.items.value" :key="note.id">
				<div v-if="i > 0 && isSeparatorNeeded(paginator.items.value[i -1].createdAt, note.createdAt)" :data-scroll-anchor="note.id">
					<div :class="$style.date">
						<span><i class="ti ti-chevron-up"></i> {{ getSeparatorInfo(paginator.items.value[i -1].createdAt, note.createdAt)?.prevText }}</span>
						<span style="height: 1em; width: 1px; background: var(--MI_THEME-divider);"></span>
						<span>{{ getSeparatorInfo(paginator.items.value[i -1].createdAt, note.createdAt)?.nextText }} <i class="ti ti-chevron-down"></i></span>
					</div>
					<MkNote :class="[$style.note, props.pixelfedMode && $style.pixelfedCard]" :note="note" :withHardMute="true"/>
				</div>
				<div v-else-if="note._shouldInsertAd_" :data-scroll-anchor="note.id">
					<MkNote :class="[$style.note, props.pixelfedMode && $style.pixelfedCard]" :note="note" :withHardMute="true"/>
					<div :class="$style.ad">
						<MkAd :preferForms="['horizontal', 'horizontal-big']"/>
					</div>
				</div>
				<MkNote v-else :class="[$style.note, props.pixelfedMode && $style.pixelfedCard]" :note="note" :withHardMute="true" :data-scroll-anchor="note.id"/>
			</template>
		</component>
		<button v-show="paginator.canFetchOlder.value" key="_more_" v-appear="prefer.s.enableInfiniteScroll ? paginator.fetchOlder : null" :disabled="paginator.fetchingOlder.value" class="_button" :class="$style.more" @click="paginator.fetchOlder">
			<div v-if="!paginator.fetchingOlder.value">{{ i18n.ts.loadMore }}</div>
			<MkLoading v-else :inline="true"/>
		</button>
	</div>
</component>
</template>

<script lang="ts" setup>
import { computed, watch, onUnmounted, provide, useTemplateRef, TransitionGroup, onMounted, onActivated, onDeactivated, shallowRef, ref, markRaw } from 'vue';
import * as Misskey from 'misskey-js';
import { useInterval } from '@@/js/use-interval.js';
import { useDocumentVisibility } from '@@/js/use-document-visibility.js';
import { getScrollContainer, isHeadVisible, scrollToTop } from '@@/js/scroll.js';
import type { BasicTimelineType } from '@/timelines.js';
import type { SoundStore } from '@/preferences/def.js';
import type { IPaginator, MisskeyEntity } from '@/utility/paginator.js';
import MkPullToRefresh from '@/components/MkPullToRefresh.vue';
import { useStream } from '@/stream.js';
import * as sound from '@/utility/sound.js';
import { $i } from '@/i.js';
import { instance } from '@/instance.js';
import { prefer } from '@/preferences.js';
import { store } from '@/store.js';
import MkNote from '@/components/MkNote.vue';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import { DI } from '@/di.js';
import { globalEvents, useGlobalEvent } from '@/events.js';
import { isSeparatorNeeded, getSeparatorInfo } from '@/utility/timeline-date-separate.js';
import { Paginator, SECOND_FETCH_LIMIT } from '@/utility/paginator.js';
import { makeHotkey } from '@/utility/hotkey.js';
import { randomId } from '@/utility/random-id.js';

const props = withDefaults(defineProps<{
	src: BasicTimelineType | 'mentions' | 'directs' | 'list' | 'antenna' | 'channel' | 'role' | 'relay';
	list?: string;
	antenna?: string;
	channel?: string;
	role?: string;
	relays?: string[] | null;
	sound?: boolean;
	customSound?: SoundStore | null;
	withRenotes?: boolean;
	withReplies?: boolean;
	withSensitive?: boolean;
	onlyFiles?: boolean;
	// JUICE: ホームタイムラインをローカルユーザーの投稿だけに絞り込む
	localOnly?: boolean;
	// JUICE: 「小説」フラグが付いた投稿だけに絞り込む
	onlyNovel?: boolean;
	// JUICE: ホーム・ソーシャルタイムラインに、ホーム・鍵・DMの投稿を出さない
	onlyPublic?: boolean;
	// JUICE: メディアタイムライン表示中か(PixelFed風の見た目に切り替える)。呼び出し元のtimeline.vueでは
	// このコンポーネント自身のsrcが実際のタイムライン種別('home'等)になり'media'にはならないため、
	// 別途boolean propとして渡してもらう
	pixelfedMode?: boolean;
	// JUICE: 「.」キーでの更新(Xと同じく、スクロール中なら先頭へ戻るだけ・先頭に居れば新着を取りに行く)を有効にするか。
	// ページの主役になっているタイムラインでだけ有効にする(デッキのカラムやウィジェットのように、
	// 同じ画面にいくつも並ぶ場所は対象にしない)。マウント時の値で決まり、途中で切り替えても反映されない
	refreshHotkey?: boolean;
}>(), {
	withRenotes: true,
	withReplies: false,
	withSensitive: true,
	onlyFiles: false,
	localOnly: false,
	onlyNovel: false,
	onlyPublic: false,
	sound: false,
	customSound: null,
	pixelfedMode: false,
	refreshHotkey: false,
});

provide('inTimeline', true);
provide('tl_withSensitive', computed(() => props.withSensitive));
provide(DI.inChannel, computed(() => props.src === 'channel' ? props.channel ?? null : null));
provide(DI.inRelayTimeline, computed(() => props.src === 'relay')); // JUICE: リレーTLでのみノートの配送元リレー表示を有効にする
// JUICE: このコンポーネントの子孫(MkNote・MkMediaImage等)だけにスコープを閉じるため、ここでprovideする
// (呼び出し元のtimeline.vueページ全体でprovideすると、ヘッダーのアバター等の無関係な子孫にまで波及してしまう)
provide(DI.inMediaTimeline, computed(() => props.pixelfedMode));

let paginator: IPaginator<Misskey.entities.Note>;

if (props.src === 'antenna') {
	paginator = markRaw(new Paginator('antennas/notes', {
		computedParams: computed(() => ({
			antennaId: props.antenna!,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'home') {
	paginator = markRaw(new Paginator('notes/timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			localOnly: props.localOnly,
			onlyNovel: props.onlyNovel,
			onlyPublic: props.onlyPublic,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'local') {
	paginator = markRaw(new Paginator('notes/local-timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withReplies: props.withReplies,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'social') {
	paginator = markRaw(new Paginator('notes/hybrid-timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withReplies: props.withReplies,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
			onlyPublic: props.onlyPublic,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'global') {
	paginator = markRaw(new Paginator('notes/global-timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'mentions') {
	paginator = markRaw(new Paginator('notes/mentions', {
		useShallowRef: true,
	}));
} else if (props.src === 'directs') {
	paginator = markRaw(new Paginator('notes/mentions', {
		params: {
			visibility: 'specified',
		},
		useShallowRef: true,
	}));
} else if (props.src === 'list') {
	paginator = markRaw(new Paginator('notes/user-list-timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			listId: props.list!,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'channel') {
	paginator = markRaw(new Paginator('channels/timeline', {
		computedParams: computed(() => ({
			channelId: props.channel!,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'role') {
	paginator = markRaw(new Paginator('roles/notes', {
		computedParams: computed(() => ({
			roleId: props.role!,
		})),
		useShallowRef: true,
	}));
} else if (props.src === 'relay') {
	paginator = markRaw(new Paginator('notes/relay-timeline', {
		computedParams: computed(() => ({
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			relayIds: props.relays && props.relays.length > 0 ? props.relays : undefined,
		})),
		useShallowRef: true,
	}));
} else {
	throw new Error('Unrecognized timeline type: ' + props.src);
}

onMounted(() => {
	paginator.init();

	if (paginator.computedParams) {
		watch(paginator.computedParams, () => {
			paginator.reload();
		}, { immediate: false, deep: true });
	}
});

function isTop() {
	if (scrollContainer == null) return true;
	if (rootEl.value == null) return true;
	const scrollTop = scrollContainer.scrollTop;
	const tlTop = rootEl.value.offsetTop - scrollContainer.offsetTop;
	return scrollTop <= tlTop;
}

let scrollContainer: HTMLElement | null = null;

function onScrollContainerScroll() {
	if (isTop()) {
		paginator.releaseQueue();
	}
}

const rootEl = useTemplateRef('rootEl');
watch(rootEl, (el) => {
	if (el && scrollContainer == null) {
		scrollContainer = getScrollContainer(el);
		if (scrollContainer == null) return;
		scrollContainer.addEventListener('scroll', onScrollContainerScroll, { passive: true }); // ほんとはscrollendにしたいけどiosが非対応
	}
}, { immediate: true });

onUnmounted(() => {
	if (scrollContainer) {
		scrollContainer.removeEventListener('scroll', onScrollContainerScroll);
	}
});

const visibility = useDocumentVisibility();
let isPausingUpdate = false;

watch(visibility, () => {
	if (visibility.value === 'hidden') {
		isPausingUpdate = true;
	} else { // 'visible'
		isPausingUpdate = false;
		if (isTop()) {
			releaseQueue();
		}
	}
});

let adInsertionCounter = 0;

const MIN_POLLING_INTERVAL = 1000 * 10;
const POLLING_INTERVAL =
	prefer.s.pollingInterval === 1 ? MIN_POLLING_INTERVAL * 1.5 * 1.5 :
	prefer.s.pollingInterval === 2 ? MIN_POLLING_INTERVAL * 1.5 :
	prefer.s.pollingInterval === 3 ? MIN_POLLING_INTERVAL :
	MIN_POLLING_INTERVAL;

if (!store.s.realtimeMode) {
	// TODO: 先頭のノートの作成日時が1日以上前であれば流速が遅いTLと見做してインターバルを通常より延ばす
	useInterval(async () => {
		paginator.fetchNewer({
			toQueue: !isTop() || isPausingUpdate,
		});
	}, POLLING_INTERVAL, {
		immediate: false,
		afterMounted: true,
	});

	useGlobalEvent('notePosted', (note) => {
		paginator.fetchNewer({
			toQueue: !isTop() || isPausingUpdate,
		});
	});
}

useGlobalEvent('noteDeleted', (noteId) => {
	paginator.removeItem(noteId);
});

useGlobalEvent('noteRemovedFromAntenna', (antennaId, noteId) => {
	if (props.src === 'antenna' && props.antenna === antennaId) {
		paginator.removeItem(noteId);
	}
});

function releaseQueue() {
	paginator.releaseQueue();
	scrollToTop(rootEl.value!);
}

function prepend(note: Misskey.entities.Note & MisskeyEntity) {
	adInsertionCounter++;

	if (instance.notesPerOneAd > 0 && adInsertionCounter % instance.notesPerOneAd === 0) {
		note._shouldInsertAd_ = true;
	}

	if (isTop() && !isPausingUpdate) {
		paginator.prepend(note);
	} else {
		paginator.enqueue(note);
	}

	if (props.sound) {
		if (props.customSound) {
			sound.playMisskeySfxFile(props.customSound);
		} else {
			sound.playMisskeySfx($i && (note.userId === $i.id) ? 'noteMy' : 'note');
		}
	}
}

const stream = store.s.realtimeMode ? useStream() : null;

const connections = {
	antenna: null as Misskey.IChannelConnection<Misskey.Channels['antenna']> | null,
	homeTimeline: null as Misskey.IChannelConnection<Misskey.Channels['homeTimeline']> | null,
	localTimeline: null as Misskey.IChannelConnection<Misskey.Channels['localTimeline']> | null,
	hybridTimeline: null as Misskey.IChannelConnection<Misskey.Channels['hybridTimeline']> | null,
	globalTimeline: null as Misskey.IChannelConnection<Misskey.Channels['globalTimeline']> | null,
	main: null as Misskey.IChannelConnection<Misskey.Channels['main']> | null,
	userList: null as Misskey.IChannelConnection<Misskey.Channels['userList']> | null,
	channel: null as Misskey.IChannelConnection<Misskey.Channels['channel']> | null,
	roleTimeline: null as Misskey.IChannelConnection<Misskey.Channels['roleTimeline']> | null,
	relayTimeline: null as Misskey.IChannelConnection<Misskey.Channels['relayTimeline']> | null,
};

function connectChannel() {
	if (stream == null) return;
	if (props.src === 'antenna') {
		if (props.antenna == null) return;
		connections.antenna = stream.useChannel('antenna', {
			antennaId: props.antenna,
		});
		connections.antenna.on('note', prepend);
	} else if (props.src === 'home') {
		connections.homeTimeline = stream.useChannel('homeTimeline', {
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
			localOnly: props.localOnly,
			onlyPublic: props.onlyPublic,
		});
		connections.main = stream.useChannel('main');
		connections.homeTimeline.on('note', prepend);
	} else if (props.src === 'local') {
		connections.localTimeline = stream.useChannel('localTimeline', {
			withRenotes: props.withRenotes,
			withReplies: props.withReplies,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
		});
		connections.localTimeline.on('note', prepend);
	} else if (props.src === 'social') {
		connections.hybridTimeline = stream.useChannel('hybridTimeline', {
			withRenotes: props.withRenotes,
			withReplies: props.withReplies,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
			onlyPublic: props.onlyPublic,
		});
		connections.hybridTimeline.on('note', prepend);
	} else if (props.src === 'global') {
		connections.globalTimeline = stream.useChannel('globalTimeline', {
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			onlyNovel: props.onlyNovel,
		});
		connections.globalTimeline.on('note', prepend);
	} else if (props.src === 'mentions') {
		connections.main = stream.useChannel('main');
		connections.main.on('mention', prepend);
	} else if (props.src === 'directs') {
		connections.main = stream.useChannel('main');
		connections.main.on('mention', note => {
			if (note.visibility === 'specified') {
				prepend(note);
			}
		});
	} else if (props.src === 'list') {
		if (props.list == null) return;
		connections.userList = stream.useChannel('userList', {
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			listId: props.list,
		});
		connections.userList.on('note', prepend);
	} else if (props.src === 'channel') {
		if (props.channel == null) return;
		connections.channel = stream.useChannel('channel', {
			channelId: props.channel,
		});
		connections.channel.on('note', prepend);
	} else if (props.src === 'role') {
		if (props.role == null) return;
		connections.roleTimeline = stream.useChannel('roleTimeline', {
			roleId: props.role,
		});
		connections.roleTimeline.on('note', prepend);
	} else if (props.src === 'relay') {
		connections.relayTimeline = stream.useChannel('relayTimeline', {
			withRenotes: props.withRenotes,
			withFiles: props.onlyFiles ? true : undefined,
			relayIds: props.relays && props.relays.length > 0 ? props.relays : undefined,
		});
		connections.relayTimeline.on('note', prepend);
	}
}

function disconnectChannel() {
	for (const key in connections) {
		const conn = connections[key as keyof typeof connections];
		if (conn != null) {
			conn.dispose();
			connections[key as keyof typeof connections] = null;
		}
	}
}

if (store.s.realtimeMode) {
	connectChannel();
}

watch(() => [props.list, props.antenna, props.channel, props.role, props.relays, props.withRenotes, props.localOnly, props.onlyNovel, props.onlyPublic], () => {
	if (store.s.realtimeMode) {
		disconnectChannel();
		connectChannel();
	}
});
watch(() => props.withSensitive, reloadTimeline);

onUnmounted(() => {
	disconnectChannel();
});

function reloadTimeline() {
	return new Promise<void>((res) => {
		adInsertionCounter = 0;

		paginator.reload().then(() => {
			res();
		});
	});
}

//#region JUICE: 「.」キーでの更新
// Xと同じ二段構え。スクロールしていれば先頭へ戻るだけにして、すでに先頭に居るときに押されたら新着を取りに行く
const REFRESH_INDICATOR_MIN_DURATION = 500;
const REFRESH_HOTKEY_SELECTOR = '[data-juice-refresh-hotkey]';
// 「.」キーが有効なタイムライン同士で、どれが反応するかを決めるための目印(有効なときだけルート要素のdata属性に出す)
const refreshHotkeyId = randomId();
const refreshing = ref(false);
// 新着を取りに行っている途中でタイムラインが片付けられたら(別のタイムラインに切り替えたときなど)、戻ってきた結果は使わない
let refreshHotkeyDisposed = false;
onUnmounted(() => {
	refreshHotkeyDisposed = true;
});
// ストリーミングが切れていた間のノートは、つながり直しても届かない。つながり直したあとに新しいノートが1つでも出ていると、
// それより新しいものだけを取りに行っても、間が抜けたままになってしまう
let mayHaveMissedNotes = false;

/** ポーリングなどで新着の取得がすでに走っていれば、それが終わるまで待つ */
function untilFetchedNewer(): Promise<void> {
	return new Promise<void>((resolve) => {
		if (!paginator.fetchingNewer.value) {
			resolve();
			return;
		}

		const stop = watch(paginator.fetchingNewer, (fetching) => {
			if (fetching) return;
			stop();
			resolve();
		});
	});
}

async function refreshByHotkey() {
	if (paginator.fetching.value) return;

	// 空・エラー表示中は「これより新しいもの」の基準になるノートが無いので、丸ごと読み込み直す
	if (rootEl.value == null || paginator.items.value.length === 0) {
		if (refreshing.value) return;
		await reloadTimeline();
		return;
	}

	// 先頭へ戻るのは、新着を取りに行っている間でも受け付ける
	if (!isHeadVisible(rootEl.value)) {
		// 溜まっていた新着は、先頭に着いた時点でonScrollContainerScrollが出してくれる
		scrollToTop(rootEl.value, { behavior: 'instant' });
		return;
	}

	if (refreshing.value) return;

	// 切れている間は、新しいノートがひとりでに出ることはないので、いつもどおり続きを取りに行けば間は抜けない
	// (丸ごと読み込み直すと、オフラインのときに、出ていたノートまで消えてしまう)。つながり直してから押されたときに読み込み直す
	if (mayHaveMissedNotes && stream?.state === 'connected') {
		mayHaveMissedNotes = false;
		await reloadTimeline();
		return;
	}

	refreshing.value = true;
	const startedAt = Date.now();

	try {
		// すでに走っている取得と同じものを二重に受け取らないよう、先にそれを終わらせて出しておく
		await untilFetchedNewer();
		// 待っている間に片付けられた・丸ごとの読み込み直しが始まっていたら、ここでやめる(読み込み直しはそちらに任せる)
		if (refreshHotkeyDisposed || paginator.fetching.value) return;
		// 待っている間にスクロールされていたら出さない(キューに置いたまま「新しいノート」ボタンに任せる)
		if (isTop()) paginator.releaseQueue();

		// 何件あったかを見てから出したいので、いったんキューで受ける
		await paginator.fetchNewer({ toQueue: true });
		if (refreshHotkeyDisposed) return;
		// 取りに行っている間にストリーミングで届いたノートは、取得したものより新しい。それがキューに入っていても、先に出ていても、
		// 新しい順に出るようにしておく(スクロールされていて、あとで出すことになったときも)
		paginator.sortQueue();

		// 取りに行っている間にスクロールされていたら何もせず、キューに置いたまま「新しいノート」ボタンに任せる
		if (isTop()) {
			if (paginator.queuedAheadItemsCount.value >= SECOND_FETCH_LIMIT) {
				// 1回で取り切れないほど間が空いていた場合、続きから出しても最新には追いつかないので丸ごと読み込み直す
				refreshing.value = false;
				await reloadTimeline();
				return;
			}

			paginator.releaseQueue();
		}

		// 新着が無いと画面が何も変わらないので、押したことが伝わる程度には表示を残す
		const rest = REFRESH_INDICATOR_MIN_DURATION - (Date.now() - startedAt);
		if (rest > 0) await new Promise<void>(resolve => window.setTimeout(resolve, rest));
	} finally {
		refreshing.value = false;
	}
}

/**
 * そのタイムラインが載っているページに、いま画面で見えている所があるか。
 * ウィンドウやダイアログ、重ねて表示されたページの裏に回っているとき、KeepAliveの中で画面に出ないまま作られたときはfalse
 */
function isPageVisible(host: HTMLElement): boolean {
	const page = getScrollContainer(host) ?? host;
	const rect = page.getBoundingClientRect();
	const left = Math.max(rect.left, 0);
	const top = Math.max(rect.top, 0);
	const width = Math.min(rect.right, window.innerWidth) - left;
	const height = Math.min(rect.bottom, window.innerHeight) - top;
	if (width < 1 || height < 1) return false;

	// 小さいもの(マスコットなど)が1か所に重なっているだけで「隠れている」としないよう、何か所か見る
	for (const fx of [0.5, 0.25, 0.75]) {
		for (const fy of [0.5, 0.25, 0.75]) {
			const front = window.document.elementFromPoint(left + (width * fx), top + (height * fy));
			if (front != null && page.contains(front)) return true;
		}
	}

	return false;
}

/** 「.」キーに反応するのが自分かどうか */
function isRefreshHotkeyTarget(): boolean {
	const visible = Array.from(window.document.querySelectorAll<HTMLElement>(REFRESH_HOTKEY_SELECTOR)).filter(isPageVisible);
	// いくつも見えているとき(ウィンドウでもタイムラインを開いているときなど)は、マウスが乗っているものを優先して1つに絞る
	const hovered = visible.filter(host => (getScrollContainer(host) ?? host).matches(':hover'));
	const target = (hovered.length > 0 ? hovered : visible).at(-1);
	return target != null && target.dataset.juiceRefreshHotkey === refreshHotkeyId;
}

if (props.refreshHotkey) {
	const onKeydown = makeHotkey({
		// 「.」をShiftつきで打つ配列(AZERTYなど)もあるのでshift+.も受ける
		'.|shift+.': {
			// 先頭へ戻った直後の2回目もすぐ拾えるよう、makeHotkey側の連続入力の抑止(500ms)は使わず、押しっぱなしだけ自前で弾く
			allowRepeat: true,
			callback: (ev) => {
				if (ev.repeat || !isRefreshHotkeyTarget()) return;
				refreshByHotkey();
			},
		},
	});

	// ページはKeepAliveで保持されるので、裏に回っている間は外しておく
	const listen = () => window.document.addEventListener('keydown', onKeydown, { passive: false });
	const unlisten = () => window.document.removeEventListener('keydown', onKeydown);

	onMounted(listen);
	onActivated(listen);
	onDeactivated(unlisten);
	onUnmounted(unlisten);

	const onStreamDisconnected = () => {
		mayHaveMissedNotes = true;
	};
	stream?.on('_disconnected_', onStreamDisconnected);
	onUnmounted(() => {
		stream?.off('_disconnected_', onStreamDisconnected);
	});
}
//#endregion

defineExpose({
	reloadTimeline,
});
</script>

<style lang="scss" module>
.transition_x_move {
	transition: transform 0.7s cubic-bezier(0.23, 1, 0.32, 1);
}

.transition_x_enterActive {
	transition: transform 0.7s cubic-bezier(0.23, 1, 0.32, 1), opacity 0.7s cubic-bezier(0.23, 1, 0.32, 1);

	&.note,
	.note {
		/* Skip Note Rendering有効時、TransitionGroupでnoteを追加するときに一瞬がくっとなる問題を抑制する */
		content-visibility: visible !important;
	}
}

.transition_x_leaveActive {
	transition: height 0.2s cubic-bezier(0,.5,.5,1), opacity 0.2s cubic-bezier(0,.5,.5,1);
}

.transition_x_enterFrom {
	opacity: 0;
	transform: translateY(max(-64px, -100%));
}

@supports (interpolate-size: allow-keywords) {
	.transition_x_leaveTo {
		interpolate-size: allow-keywords; // heightのtransitionを動作させるために必要
		height: 0;
	}
}

.transition_x_leaveTo {
	opacity: 0;
}

.notes {
	container-type: inline-size;
	// JUICE: 入れ物の地の色だけを差し替えられるようにする(JUICEのエントランスで、背景画像の上で半透明にするため)
	background: var(--juiceTimelineBg, var(--MI_THEME-panel));
}

.note:not(:empty) {
	border-bottom: solid 0.5px var(--MI_THEME-divider);
}

// JUICE: メディアタイムラインではPixelFed風に、罫線区切りの代わりにカード同士を余白で区切る
.pixelfedFeed {
	background: none;
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 12px;
}

.pixelfedCard {
	border-radius: 15px;
	overflow: clip;
	box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
	background: var(--MI_THEME-panel);
}

// JUICE: .note:not(:empty)の罫線指定と詳細度を同点にせず確実に上書きするため、
// .noteと結合したセレクタにする(将来.note側の定義位置が変わっても壊れないように)
.note.pixelfedCard:not(:empty) {
	border-bottom: none;
}

.new {
	--gapFill: 0.5px; // 上位ヘッダーの高さにフォントの関係などで少数が含まれると、レンダリングエンジンによっては隙間が表示されてしまうため、隙間を隠すために少しずらす

	position: sticky;
	top: calc(var(--MI-stickyTop, 0px) - var(--gapFill));
	z-index: 1000;
	width: 100%;
	box-sizing: border-box;
	padding: calc(10px + var(--gapFill)) 0 10px 0;
}

/* 疑似progressive blur */
.newBg1, .newBg2 {
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	bottom: 0;
}

.newBg1 {
	height: 100%;
	-webkit-backdrop-filter: var(--MI-blur, blur(2px));
	backdrop-filter: var(--MI-blur, blur(2px));
	mask-image: linear-gradient( /* 疑似Easing Linear Gradients */
		to top,
		rgb(0 0 0 / 0%) 0%,
		rgb(0 0 0 / 4.9%) 7.75%,
		rgb(0 0 0 / 10.4%) 11.25%,
		rgb(0 0 0 / 45%) 23.55%,
		rgb(0 0 0 / 55%) 26.45%,
		rgb(0 0 0 / 89.6%) 38.75%,
		rgb(0 0 0 / 95.1%) 42.25%,
		rgb(0 0 0 / 100%) 50%
	);
}

.newBg2 {
	height: 75%;
	-webkit-backdrop-filter: var(--MI-blur, blur(4px));
	backdrop-filter: var(--MI-blur, blur(4px));
	mask-image: linear-gradient( /* 疑似Easing Linear Gradients */
		to top,
		rgb(0 0 0 / 0%) 0%,
		rgb(0 0 0 / 4.9%) 15.5%,
		rgb(0 0 0 / 10.4%) 22.5%,
		rgb(0 0 0 / 45%) 47.1%,
		rgb(0 0 0 / 55%) 52.9%,
		rgb(0 0 0 / 89.6%) 77.5%,
		rgb(0 0 0 / 95.1%) 91.9%,
		rgb(0 0 0 / 100%) 100%
	);
}

.newButton {
	position: relative;
	display: block;
	padding: 6px 12px;
	border-radius: 999px;
	width: max-content;
	margin: auto;
	background: var(--MI_THEME-accent);
	color: var(--MI_THEME-fgOnAccent);
	font-size: 90%;

	&:hover {
		background: hsl(from var(--MI_THEME-accent) h s calc(l + 5));
	}

	&:active {
		background: hsl(from var(--MI_THEME-accent) h s calc(l - 5));
	}
}

// JUICE: 「.」キーで新着を取りに行っている間の表示。枠自体は高さ0にして、中身だけをノートの上に重ねる
.refreshing {
	position: sticky;
	top: var(--MI-stickyTop, 0px);
	z-index: 1000;
	height: 0;
	pointer-events: none;
}

.refreshingBody {
	position: absolute;
	top: 12px;
	left: 0;
	right: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	width: 36px;
	height: 36px;
	margin: 0 auto;
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: 999px;
	background: var(--MI_THEME-popup);
	box-shadow: 0 2px 10px var(--MI_THEME-shadow);
	font-size: 18px;
	line-height: 1;
}

// JUICE: 読み上げ専用(見た目には出さない)
.refreshingStatus {
	position: absolute;
	clip: rect(0, 0, 0, 0);
	pointer-events: none;
}

// JUICE: 「.」キーの表示の出入り
.transition_refreshing_enterActive,
.transition_refreshing_leaveActive {
	transition: opacity 0.15s ease, transform 0.15s ease;
}

.transition_refreshing_enterFrom,
.transition_refreshing_leaveTo {
	opacity: 0;
	transform: translateY(-8px);
}

.date {
	display: flex;
	font-size: 85%;
	align-items: center;
	justify-content: center;
	gap: 1em;
	padding: 8px 8px;
	margin: 0 auto;
	border-bottom: solid 0.5px var(--MI_THEME-divider);
}

.ad {
	padding: 8px;
	background-size: auto auto;
	background-image: repeating-linear-gradient(45deg, transparent, transparent 8px, var(--MI_THEME-bg) 8px, var(--MI_THEME-bg) 14px);
	border-bottom: solid 0.5px var(--MI_THEME-divider);

	&:empty {
		display: none;
	}
}

.more {
	display: block;
	width: 100%;
	box-sizing: border-box;
	padding: 16px;
	background: var(--MI_THEME-panel);
}
</style>
