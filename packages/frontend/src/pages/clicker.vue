<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<MkClickerGame/>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import MkClickerGame from '@/components/MkClickerGame.vue';
import { definePage } from '@/page.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { selectFile } from '@/utility/drive.js';
import type { MenuItem } from '@/types/menu.js';

// JUICE: クッキーの画像を、自分のドライブの画像に替える
async function changeCookieImage(anchorElement: EventTarget | null) {
	const file = await selectFile({
		anchorElement,
		multiple: false,
		label: i18n.ts._juice.clickerChangeCookieImage,
	});
	if (!file.type.startsWith('image/')) {
		os.alert({ type: 'error', text: i18n.ts._juice.clickerCookieImageNotImage });
		return;
	}
	prefer.commit('clickerCookieImageUrl', file.url);
}

const headerActions = computed(() => [{
	icon: 'ti ti-photo',
	text: i18n.ts._juice.clickerChangeCookieImage,
	handler: (ev: PointerEvent) => {
		const anchorElement = ev.currentTarget ?? ev.target;
		if (prefer.s.clickerCookieImageUrl == null) {
			changeCookieImage(anchorElement);
			return;
		}
		const menu: MenuItem[] = [{
			text: i18n.ts._juice.clickerChangeCookieImage,
			icon: 'ti ti-photo',
			action: () => changeCookieImage(anchorElement),
		}, {
			text: i18n.ts._juice.clickerResetCookieImage,
			icon: 'ti ti-arrow-back-up',
			action: () => prefer.commit('clickerCookieImageUrl', null),
		}];
		os.popupMenu(menu, anchorElement);
	},
}]);

definePage(() => ({
	title: '🍪👈',
	icon: 'ti ti-cookie',
}));
</script>

<style lang="scss" module>

</style>
