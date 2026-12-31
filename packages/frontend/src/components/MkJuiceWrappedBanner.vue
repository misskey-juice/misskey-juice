<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 年末年始に「JUICE Wrapped」(1年のふりかえり)を知らせる。閉じると、その年の分はもう出さない -->
<template>
<div v-if="shown" :class="$style.root">
	<MkA to="/juice-wrapped" :class="$style.link">
		<MkJuiceSlice :class="$style.slice" aria-hidden="true"/>
		<span :class="$style.text">
			<b :class="$style.title">{{ JUICE_WRAPPED_NAME }} {{ year }}</b>
			<span>{{ addBreakHints(i18n.tsx._juiceWrapped.bannerText({ year: year! })) }}</span>
		</span>
		<span :class="$style.open">{{ i18n.ts._juiceWrapped.open }}</span>
	</MkA>
	<button class="_button" :class="$style.close" :aria-label="i18n.ts.close" :title="i18n.ts.close" @click="close"><i class="ti ti-x"></i></button>
</div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import MkJuiceSlice from '@/components/MkJuiceSlice.vue';
import { juicePublicSettingsCache } from '@/cache.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { store } from '@/store.js';
import { addBreakHints, getJuiceWrappedBannerYear, JUICE_WRAPPED_NAME } from '@/utility/juice-wrapped.js';

const year = getJuiceWrappedBannerYear(new Date());

const shown = computed(() => $i != null
	&& year != null
	&& store.r.juiceWrappedBannerClosedYear.value < year
	// 起動したときに読み込まれる(boot/common.ts)。それまでは出さない
	&& juicePublicSettingsCache.value.value?.juiceWrappedEnabled === true);

function close() {
	if (year != null) store.set('juiceWrappedBannerClosedYear', year);
}
</script>

<style lang="scss" module>
.root {
	container-type: inline-size;
	position: relative;
	border-radius: var(--MI-radius);
	background: #ff9f2e;
	color: #3a1600;
	overflow: clip;
}

.link {
	display: flex;
	align-items: center;
	gap: 14px;
	min-height: 72px;
	box-sizing: border-box;
	padding: 10px 48px 10px 96px;
	text-decoration: none;

	&:focus-visible {
		outline: solid 3px #3a1600;
		outline-offset: -5px;
		border-radius: var(--MI-radius);
	}
}

.slice {
	position: absolute;
	top: 50%;
	left: -28px;
	width: 108px;
	transform: translateY(-50%) rotate(18deg);
	transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.3, 1);

	.link:hover > & {
		transform: translateY(-50%) rotate(90deg);
	}
}

.text {
	flex: 1;
	min-width: 0;
	display: grid;
	font-size: 0.95em;
	line-height: 1.45;
	word-break: keep-all; // 「ジュ|ース」のような、ことばの途中で折り返さない
	overflow-wrap: anywhere;
}

.title {
	font-size: 1.15em;
}

.open {
	flex-shrink: 0;
	padding: 7px 16px;
	border-radius: 999px;
	background: #3a1600;
	color: #fff3d9;
	font-weight: bold;
}

.close {
	position: absolute;
	top: 50%;
	right: 6px;
	width: 36px;
	height: 36px;
	margin-top: -18px;
	border-radius: 50%;

	&:hover {
		background: rgb(58 22 0 / 0.12);
	}
}

// 狭いときは、全体を押せるのでボタンは出さない
@container (max-width: 420px) {
	.open {
		display: none;
	}
}
</style>
