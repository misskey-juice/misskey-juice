<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkModal ref="modal" v-slot="{ type }" :zPriority="'high'" :anchorElement="anchorElement" @click="modal?.close()" @closed="emit('closed')" @esc="modal?.close()">
	<div class="_popup" :class="{ [$style.root]: true, [$style.asDrawer]: type === 'drawer' }">
		<div :class="[$style.label, $style.item]">
			{{ i18n.ts.visibility }}
		</div>
		<button key="public" :disabled="isSilenced || isReplyVisibilitySpecified" class="_button" :class="[$style.item, { [$style.active]: v === 'public' }]" data-index="1" @click="choose('public')">
			<div :class="$style.icon"><i class="ti ti-world"></i></div>
			<div :class="$style.body">
				<span :class="$style.itemTitle">{{ i18n.ts._visibility.public }}</span>
				<span :class="$style.itemDescription">{{ i18n.ts._visibility.publicDescription }}</span>
			</div>
		</button>
		<button key="home" :disabled="isReplyVisibilitySpecified" class="_button" :class="[$style.item, { [$style.active]: v === 'home' }]" data-index="2" @click="choose('home')">
			<div :class="$style.icon"><i class="ti ti-home"></i></div>
			<div :class="$style.body">
				<span :class="$style.itemTitle">{{ i18n.ts._visibility.home }}</span>
				<span :class="$style.itemDescription">{{ i18n.ts._visibility.homeDescription }}</span>
			</div>
		</button>
		<button key="followers" :disabled="isReplyVisibilitySpecified" class="_button" :class="[$style.item, { [$style.active]: v === 'followers' }]" data-index="3" @click="choose('followers')">
			<div :class="$style.icon"><i class="ti ti-lock"></i></div>
			<div :class="$style.body">
				<span :class="$style.itemTitle">{{ i18n.ts._visibility.followers }}</span>
				<span :class="$style.itemDescription">{{ i18n.ts._visibility.followersDescription }}</span>
			</div>
		</button>
		<!-- JUICE: 相互のみ(投稿した時点で相互フォローの人を宛先にした指名のノート)。指名のノートへの返信では選べない
		(公開・ホーム・フォロワーと同じ。やりとりの外の人にまで返信が見えてしまうため)。返信先が「相互のみ」のノートなら選べる -->
		<button key="mutual" :disabled="isReplyVisibilitySpecified && !isReplyMutualOnly" class="_button" :class="[$style.item, { [$style.active]: v === 'specified' && mutualOnly }]" data-index="4" @click="choose('specified', true)">
			<div :class="$style.icon"><i class="ti ti-friends"></i></div>
			<div :class="$style.body">
				<span :class="$style.itemTitle">{{ i18n.ts._visibility.mutual }}</span>
				<span :class="$style.itemDescription">{{ i18n.ts._visibility.mutualDescription }}</span>
			</div>
		</button>
		<button key="specified" class="_button" :class="[$style.item, { [$style.active]: v === 'specified' && !mutualOnly }]" data-index="5" @click="choose('specified')">
			<div :class="$style.icon"><i class="ti ti-mail"></i></div>
			<div :class="$style.body">
				<span :class="$style.itemTitle">{{ i18n.ts._visibility.specified }}</span>
				<span :class="$style.itemDescription">{{ i18n.ts._visibility.specifiedDescription }}</span>
			</div>
		</button>
	</div>
</MkModal>
</template>

<script lang="ts" setup>
import { nextTick, useTemplateRef, ref } from 'vue';
import * as Misskey from 'misskey-js';
import MkModal from '@/components/MkModal.vue';
import { i18n } from '@/i18n.js';

const modal = useTemplateRef('modal');

const props = withDefaults(defineProps<{
	currentVisibility: typeof Misskey.noteVisibilities[number];
	isSilenced: boolean;
	anchorElement?: HTMLElement | null;
	isReplyVisibilitySpecified?: boolean;
	// JUICE: 今「相互のみ」を選んでいるか
	currentIsMutualOnly?: boolean;
	// JUICE: 返信先が「相互のみ」のノートか
	isReplyMutualOnly?: boolean;
}>(), {
	currentIsMutualOnly: false,
	isReplyMutualOnly: false,
});

const emit = defineEmits<{
	// JUICE: mutualOnlyは「相互のみ」を選んだときだけtrue(visibilityはspecified)
	(ev: 'changeVisibility', v: typeof Misskey.noteVisibilities[number], mutualOnly: boolean): void;
	(ev: 'closed'): void;
}>();

const v = ref(props.currentVisibility);
const mutualOnly = ref(props.currentIsMutualOnly);

function choose(visibility: typeof Misskey.noteVisibilities[number], isMutualOnly = false): void {
	v.value = visibility;
	mutualOnly.value = isMutualOnly;
	emit('changeVisibility', visibility, isMutualOnly);
	nextTick(() => {
		if (modal.value) modal.value.close();
	});
}
</script>

<style lang="scss" module>
.root {
	min-width: 240px;
	padding: 8px 0;

	/* JUICE: 「相互のみ」の説明が長いので、横に広がりすぎないようにする(入りきらない説明は折り返す) */
	&:not(.asDrawer) {
		max-width: min(360px, 100vw);
	}

	&.asDrawer {
		padding: 12px 0 max(env(safe-area-inset-bottom, 0px), 12px) 0;
		width: 100%;
		border-radius: 24px;
		border-bottom-right-radius: 0;
		border-bottom-left-radius: 0;

		.label {
			pointer-events: none;
			font-size: 12px;
			padding-bottom: 4px;
			opacity: 0.7;
		}

		.item {
			font-size: 14px;
			padding: 10px 24px;
		}
	}
}

.label {
	pointer-events: none;
	font-size: 10px;
	padding-bottom: 4px;
	opacity: 0.7;
}

.item {
	display: flex;
	padding: 8px 14px;
	font-size: 12px;
	text-align: left;
	width: 100%;
	box-sizing: border-box;

	&:hover {
		background: rgba(0, 0, 0, 0.05);
	}

	&:active {
		background: rgba(0, 0, 0, 0.1);
	}

	&.active {
		color: var(--MI_THEME-accent);
	}
}

.icon {
	display: flex;
	justify-content: center;
	align-items: center;
	margin-right: 10px;
	width: 16px;
	top: 0;
	bottom: 0;
	margin-top: auto;
	margin-bottom: auto;
}

.body {
	flex: 1 1 auto;
	overflow: hidden;
}

.itemTitle {
	display: block;
	font-weight: bold;
}

.itemDescription {
	opacity: 0.6;
}
</style>
