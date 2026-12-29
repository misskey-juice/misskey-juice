/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import ms from 'ms';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ChannelsRepository, DriveFilesRepository } from '@/models/_.js';
import type { MiChannel } from '@/models/Channel.js';
import { IdService } from '@/core/IdService.js';
import { ChannelEntityService } from '@/core/entities/ChannelEntityService.js';
import { DI } from '@/di-symbols.js';
import { normalizeChannelFederationTag } from '@/misc/juice-channel-federation-tag.js';
import { JuiceSettingsService } from '@/core/JuiceSettingsService.js';
import { resolveChannelFederationSettings } from '@/models/JuiceSettings.js';
import { ApiError } from '../../error.js';

export const meta = {
	tags: ['channels'],

	requireCredential: true,

	prohibitMoved: true,

	kind: 'write:channels',

	requiredRolePolicy: 'canCreateChannel',

	limit: {
		duration: ms('1hour'),
		max: 10,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'Channel',
	},

	errors: {
		noSuchFile: {
			message: 'No such file.',
			code: 'NO_SUCH_FILE',
			id: 'cd1e9f3e-5a12-4ab4-96f6-5d0a2cc32050',
		},

		// JUICE
		invalidFederationTag: {
			message: 'The federation tag can contain only alphanumeric characters and underscores (up to 50 characters).',
			code: 'INVALID_FEDERATION_TAG',
			id: 'f117b0a3-f98d-46dd-abff-b02ac9f0672d',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		name: { type: 'string', minLength: 1, maxLength: 128 },
		description: { type: 'string', nullable: true, maxLength: 2048 },
		bannerId: { type: 'string', format: 'misskey:id', nullable: true },
		color: { type: 'string', minLength: 1, maxLength: 16, pattern: '^#(?:[0-9a-fA-F]{3}){1,2}$' },
		isSensitive: { type: 'boolean', nullable: true },
		allowRenoteToExternal: { type: 'boolean', nullable: true },
		// JUICE: 連合用のハッシュタグ(#juice_channel_の後ろ)。空・nullなら連合しない
		federationTag: { type: 'string', nullable: true, maxLength: 128 },
	},
	required: ['name'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.driveFilesRepository)
		private driveFilesRepository: DriveFilesRepository,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		private idService: IdService,
		private channelEntityService: ChannelEntityService,
		private juiceSettingsService: JuiceSettingsService,
	) {
		super(meta, paramDef, async (ps, me) => {
			// JUICE
			const { channelFederationTagPrefix } = resolveChannelFederationSettings(await this.juiceSettingsService.fetch());
			const federationTag = normalizeChannelFederationTag(ps.federationTag ?? null, channelFederationTagPrefix);
			if (federationTag === undefined) {
				throw new ApiError(meta.errors.invalidFederationTag);
			}

			let banner = null;
			if (ps.bannerId != null) {
				banner = await this.driveFilesRepository.findOneBy({
					id: ps.bannerId,
					userId: me.id,
				});

				if (banner == null) {
					throw new ApiError(meta.errors.noSuchFile);
				}
			}

			const channel = await this.channelsRepository.insertOne({
				id: this.idService.gen(),
				userId: me.id,
				name: ps.name,
				description: ps.description ?? null,
				bannerId: banner ? banner.id : null,
				isSensitive: ps.isSensitive ?? false,
				...(ps.color !== undefined ? { color: ps.color } : {}),
				allowRenoteToExternal: ps.allowRenoteToExternal ?? true,
				federationTag, // JUICE
			} as MiChannel);

			return await this.channelEntityService.pack(channel, me);
		});
	}
}
