<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<!-- JUICE: Enterでも検索できるようにformにする(タイムライン上部・ウィジェットの検索窓でも使う) -->
<form :class="$style.root" @submit.prevent="search">
	<input v-model="query" :class="$style.input" type="search" :placeholder="q || i18n.ts.search" :aria-label="i18n.ts.search">
	<!-- JUICE: 検索エンジンはユーザーの設定で選べる(ボタンにその名前を出す) -->
	<!-- JUICE: 狭いところ(ウィジェット)では虫眼鏡だけにする。名前はツールチップと読み上げに出す -->
	<button v-if="iconOnly" :class="$style.button" type="submit" :title="buttonLabel" :aria-label="buttonLabel"><i class="ti ti-search"></i></button>
	<button v-else :class="$style.button" type="submit"><i class="ti ti-search"></i> {{ buttonLabel }}</button>
</form>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { buildSearchUrl, searchEngineName } from '@/utility/juice-search-engines.js';

const props = defineProps<{
	q: string;
	iconOnly?: boolean;
}>();

const query = ref(props.q);

const engineName = computed(() => searchEngineName(prefer.r.mfmSearchEngine.value, prefer.r.mfmSearchEngineCustomUrl.value));
watch(() => props.q, (v) => {
	query.value = v;
});
const buttonLabel = computed(() => i18n.tsx._juice.searchWithEngine({ engine: engineName.value }));

const search = () => {
	// JUICE: 空のまま押したときは何もしない(タイムライン上部・ウィジェットの検索窓は空から始まる)
	if (query.value.trim() === '') return;
	window.open(buildSearchUrl(prefer.s.mfmSearchEngine, prefer.s.mfmSearchEngineCustomUrl, query.value), '_blank', 'noopener');
};
</script>

<style lang="scss" module>
.root {
	display: flex;
	margin: 8px 0;
}

.input {
	flex-shrink: 1;
	padding: 10px;
	width: 100%;
	height: 40px;
	font-size: 16px;
	border: solid 1px var(--MI_THEME-divider);
	border-radius: 4px 0 0 4px;
	-webkit-appearance: textfield;
}

.button {
	flex-shrink: 0;
	margin: 0;
	padding: 0 16px;
	border: solid 1px var(--MI_THEME-divider);
	border-left: none;
	border-radius: 0 4px 4px 0;

	&:active {
		box-shadow: 0 2px 4px rgba(#000, 0.15) inset;
	}
}
</style>
