<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<div ref="listEl" class="_gaps">
			<!-- JUICE: ref="listEl" は、サーバーに置いたゲームのドット絵のロゴの倍率を決めるために、一覧の幅を測る目印 -->
			<div class="_panel" :class="$style.link">
				<MkA to="/bubble-game">
					<img src="/client-assets/drop-and-fusion/logo.png" style="display: block; max-width: 100%; max-height: 200px; margin: auto;"/>
				</MkA>
			</div>
			<div class="_panel" :class="$style.link">
				<MkA to="/reversi">
					<img src="/client-assets/reversi/logo.png" style="display: block; max-width: 100%; max-height: 200px; margin: auto;"/>
				</MkA>
			</div>
			<!-- JUICE: 盆栽を育てるゲーム。専用ロゴ画像は用意していないため絵文字で代用する -->
			<div class="_panel" :class="$style.link">
				<MkA to="/bonsai" :class="$style.gameLink">
					<span :class="$style.gameEmoji">🪴</span>
					<span>{{ i18n.ts._bonsai.title }}<span class="_juice">JUICE</span></span>
				</MkA>
			</div>
			<!-- JUICE: サーバーに置いたHTMLのゲーム -->
			<div v-for="game in juiceGames" :key="game.slug" class="_panel" :class="$style.link">
				<MkA :to="`/games/${game.slug}`" :class="$style.gameLink">
					<!-- ロゴにタイトルが入っているので、画像があるときは文字のタイトルを出さない -->
					<template v-if="game.thumbnailUrl != null">
						<img
							:src="game.thumbnailUrl"
							:alt="game.title"
							loading="lazy"
							:class="[$style.gameThumbnail, { [$style.pixelated]: game.thumbnailPixelated }]"
							:style="game.thumbnailPixelated ? pixelatedThumbnailStyle(game.slug) : undefined"
							@load="onThumbnailLoad(game, $event)"
						/>
						<span class="_juice">JUICE</span>
					</template>
					<template v-else>
						<span :class="$style.gameEmoji">🎮</span>
						<span>{{ game.title }}<span class="_juice">JUICE</span></span>
					</template>
				</MkA>
			</div>
			<!-- JUICE: 絵チャ(お絵かきチャット)。ゲームではないが、みんなで遊ぶ場所としてここにも入口を置く -->
			<div v-if="$i != null && drawRoomEnabled" class="_panel" :class="$style.link">
				<MkA to="/draw" :class="$style.gameLink">
					<span :class="$style.gameEmoji">🎨</span>
					<span>{{ i18n.ts._drawRoom.title }}<span class="_juice">JUICE</span></span>
				</MkA>
			</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import type { JuiceGame } from '@/utility/juice-games.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { $i } from '@/i.js';
import { juicePublicSettingsCache } from '@/cache.js';
import { fetchJuiceGames } from '@/utility/juice-games.js';

const drawRoomEnabled = computed(() => juicePublicSettingsCache.value.value?.drawRoomEnabled ?? true);
juicePublicSettingsCache.fetch();

// JUICE: サーバーに置いたHTMLのゲーム
const juiceGames = ref<JuiceGame[]>([]);
fetchJuiceGames().then(games => {
	juiceGames.value = games;
}).catch(() => {
	// 読めなかったときは、サーバーに置いたゲームのカードを出さないだけにする
});

//#region JUICE: サーバーに置いたゲームの、ドット絵のロゴ
// ドット絵は、画面の画素で整数倍に拡大しないと、ドットの大きさがばらばらになったり、ぼやけたりする。
// そこで、画像はドットの元の大きさで置いてもらい、ここで倍率を決める
const PIXELATED_MAX_HEIGHT = 220;

const listEl = useTemplateRef('listEl');
const listWidth = ref(0);
const devicePixelRatio = ref(window.devicePixelRatio);
const thumbnailSizes = ref<Partial<Record<string, { width: number; height: number }>>>({});

function onThumbnailLoad(game: JuiceGame, ev: Event) {
	if (!game.thumbnailPixelated || !(ev.target instanceof HTMLImageElement)) return;
	thumbnailSizes.value[game.slug] = { width: ev.target.naturalWidth, height: ev.target.naturalHeight };
}

function pixelatedThumbnailStyle(slug: string) {
	const size = thumbnailSizes.value[slug];
	if (size == null || size.width === 0 || size.height === 0 || listWidth.value === 0) return undefined;
	const dpr = devicePixelRatio.value;
	// 高解像度の画面でも、1つのドットが同じ数の画素になるよう、CSSのpxではなく画面の画素で数える
	const scale = Math.floor(Math.min(listWidth.value * dpr / size.width, PIXELATED_MAX_HEIGHT * dpr / size.height));
	// 1倍でも入らない狭い画面では、CSSで縮める
	if (scale < 1) return undefined;
	return {
		width: `${size.width * scale / dpr}px`,
		height: `${size.height * scale / dpr}px`,
	};
}

const resizeObserver = new ResizeObserver(entries => {
	for (const entry of entries) listWidth.value = entry.contentRect.width;
});

// 拡大・縮小すると画面の画素の比率が変わる
function onWindowResize() {
	devicePixelRatio.value = window.devicePixelRatio;
}

const stopWatchingList = watch(listEl, (el, oldEl) => {
	if (oldEl != null) resizeObserver.unobserve(oldEl);
	if (el != null) resizeObserver.observe(el);
}, { immediate: true });

window.addEventListener('resize', onWindowResize);

onUnmounted(() => {
	stopWatchingList();
	resizeObserver.disconnect();
	window.removeEventListener('resize', onWindowResize);
});
//#endregion

definePage(() => ({
	title: 'Misskey Games',
	icon: 'ti ti-device-gamepad',
}));
</script>

<style module>
.link:focus-within {
	outline: 2px solid var(--MI_THEME-focus);
	outline-offset: -2px;
}

.gameLink {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 8px;
	padding: 20px 0;
}

.gameThumbnail {
	display: block;
	max-width: 100%;
	max-height: 200px;
}

.pixelated {
	image-rendering: pixelated;
	/* 高さはスクリプトで決めるので、縦横比が崩れないよう高さの上限を外す */
	max-height: none;
}

.gameEmoji {
	font-size: 96px;
	line-height: 1.2;
}
</style>
