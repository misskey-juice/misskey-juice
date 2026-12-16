/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import type { MiUser } from '@/models/User.js';
import type { RelaysRepository } from '@/models/_.js';
import { IdService } from '@/core/IdService.js';
import { MemorySingleCache } from '@/misc/cache.js';
import type { MiRelay } from '@/models/Relay.js';
import { QueueService } from '@/core/QueueService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { DI } from '@/di-symbols.js';
import { deepClone } from '@/misc/clone.js';
import { bindThis } from '@/decorators.js';
import { SystemAccountService } from '@/core/SystemAccountService.js';

/**
 * リレーの inbox URL 同士を比較できるよう正規化する。
 * ホスト名の大文字小文字やデフォルトポートの有無といった表記ゆれを吸収する
 */
function normalizeInboxUrl(url: string): string {
	try {
		return new URL(url).href;
	} catch {
		return url;
	}
}

function isSameInboxUrl(a: string | null, b: string): boolean {
	if (a == null) return false;
	// 完全一致しているなら正規化の必要なし
	if (a === b) return true;
	return normalizeInboxUrl(a) === normalizeInboxUrl(b);
}

@Injectable()
export class RelayService {
	private relaysCache: MemorySingleCache<MiRelay[]>;

	constructor(
		@Inject(DI.relaysRepository)
		private relaysRepository: RelaysRepository,

		private idService: IdService,
		private queueService: QueueService,
		private systemAccountService: SystemAccountService,
		private apRendererService: ApRendererService,
	) {
		this.relaysCache = new MemorySingleCache<MiRelay[]>(1000 * 60 * 10); // 10m
	}

	@bindThis
	public async addRelay(inbox: string): Promise<MiRelay> {
		const relay = await this.relaysRepository.insertOne({
			id: this.idService.gen(),
			inbox,
			status: 'requesting',
		});

		const relayActor = await this.systemAccountService.fetch('relay');
		const follow = this.apRendererService.renderFollowRelay(relay, relayActor);
		const activity = this.apRendererService.addContext(follow);
		this.queueService.deliver(relayActor, activity, relay.inbox, false);

		return relay;
	}

	@bindThis
	public async removeRelay(inbox: string): Promise<void> {
		const relay = await this.relaysRepository.findOneBy({
			inbox,
		});

		if (relay == null) {
			throw new Error('relay not found');
		}

		const relayActor = await this.systemAccountService.fetch('relay');
		const follow = this.apRendererService.renderFollowRelay(relay, relayActor);
		const undo = this.apRendererService.renderUndo(follow, relayActor);
		const activity = this.apRendererService.addContext(undo);
		this.queueService.deliver(relayActor, activity, relay.inbox, false);

		await this.relaysRepository.delete(relay.id);
		// JUICE: 承認済みリレー一覧のキャッシュ(getAcceptedRelays)が最大10分古いままだと、
		// 削除直後に同じホストを再登録した際、既に存在しないリレーIDをgetRelayForActorが
		// 返し続けてしまう(ApInboxServiceでnote.relayIdへの書き込みが外部キー違反になる)ため、
		// 削除時点で即座に無効化する
		this.relaysCache.delete();
	}

	@bindThis
	public async listRelay(): Promise<MiRelay[]> {
		const relays = await this.relaysRepository.find();
		return relays;
	}

	@bindThis
	public async relayAccepted(id: string, actor: { inbox: string | null; sharedInbox: string | null; }): Promise<string> {
		return JSON.stringify(await this.updateRequestingRelayStatus(id, actor, 'accepted'));
	}

	@bindThis
	public async relayRejected(id: string, actor: { inbox: string | null; sharedInbox: string | null; }): Promise<string> {
		return JSON.stringify(await this.updateRequestingRelayStatus(id, actor, 'rejected'));
	}

	@bindThis
	private async updateRequestingRelayStatus(id: string, actor: { inbox: string | null; sharedInbox: string | null; }, status: 'accepted' | 'rejected') {
		const relay = await this.relaysRepository.findOneBy({ id });
		if (relay == null) return { affected: 0 };
		// 応答してきたのがリレー自身でなければ受け付けない
		if (!isSameInboxUrl(actor.inbox, relay.inbox) && !isSameInboxUrl(actor.sharedInbox, relay.inbox)) return { affected: 0 };

		const result = await this.relaysRepository.update({ id, status: 'requesting' }, { status });

		// JUICE: 承認・却下を承認済み一覧のキャッシュ(getRelayForActor等)に即座に反映させる
		if ((result.affected ?? 0) > 0) this.relaysCache.delete();

		return { affected: result.affected ?? 0 };
	}

	@bindThis
	private getAcceptedRelays(): Promise<MiRelay[]> {
		return this.relaysCache.fetch(() => this.relaysRepository.findBy({
			status: 'accepted',
		}));
	}

	/**
	 * 渡されたactorが登録済みリレーのものであれば、一致したMiRelayを返す(JUICE)。
	 * リレーTL用にどのリレー経由で届いたかを特定するために使う。
	 */
	@bindThis
	public async getRelayForActor(actor: { inbox: string | null; sharedInbox: string | null }): Promise<MiRelay | null> {
		const relays = await this.getAcceptedRelays();
		return relays.find(relay =>
			isSameInboxUrl(actor.inbox, relay.inbox)
			|| isSameInboxUrl(actor.sharedInbox, relay.inbox),
		) ?? null;
	}

	@bindThis
	public async deliverToRelays(user: { id: MiUser['id']; host: null; }, activity: any): Promise<void> {
		if (activity == null) return;

		const relays = await this.getAcceptedRelays();
		if (relays.length === 0) return;

		const copy = deepClone(activity);
		if (!copy.to) copy.to = ['https://www.w3.org/ns/activitystreams#Public'];

		const signed = await this.apRendererService.attachLdSignature(copy, user);

		for (const relay of relays) {
			this.queueService.deliver(user, signed, relay.inbox, false);
		}
	}
}
