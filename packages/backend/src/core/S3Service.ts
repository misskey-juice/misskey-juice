/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import type { MiMeta } from '@/models/Meta.js';
import { HttpRequestService } from '@/core/HttpRequestService.js';
import { bindThis } from '@/decorators.js';
import type { PutObjectCommandInput } from '@aws-sdk/client-s3';

export type S3UploadSource = Buffer | { path: string; size: number };

@Injectable()
export class S3Service {
	constructor(
		private httpRequestService: HttpRequestService,
	) {
	}

	// オブジェクトストレージを使わないプロセスでは SDK を読み込まない。
	@bindThis
	public async upload(meta: MiMeta, params: Omit<PutObjectCommandInput, 'Body'>, source: S3UploadSource) {
		const { createClient, upload } = await import('@/misc/s3.js');
		await upload(createClient(meta, this.httpRequestService), params, source);
	}

	@bindThis
	public async delete(meta: MiMeta, key: string) {
		const { createClient, DeleteObjectCommand } = await import('@/misc/s3.js');
		return createClient(meta, this.httpRequestService).send(new DeleteObjectCommand({
			Bucket: meta.objectStorageBucket ?? undefined,
			Key: key,
		}));
	}

	// JUICE: 孤立オブジェクトの自動クリーンアップ(misskey-tempuraを参考)で使う、
	// バケット内のオブジェクト一覧を1ページ分取得するためのメソッド。
	// lastModifiedを返すのは、アップロード直後(S3への書き込み完了後、DriveFile行の
	// insertが完了するまでの窓)のオブジェクトを孤立候補から除外できるようにするため。
	@bindThis
	public async list(meta: MiMeta, params: { prefix?: string; continuationToken?: string; maxKeys?: number }): Promise<{ objects: { key: string; lastModified?: Date }[]; nextContinuationToken?: string }> {
		const { createClient, ListObjectsV2Command } = await import('@/misc/s3.js');
		const res = await createClient(meta, this.httpRequestService).send(new ListObjectsV2Command({
			Bucket: meta.objectStorageBucket ?? undefined,
			Prefix: params.prefix,
			ContinuationToken: params.continuationToken,
			MaxKeys: params.maxKeys,
		}));

		return {
			objects: (res.Contents ?? [])
				.filter((o): o is typeof o & { Key: string } => o.Key != null)
				.map(o => ({ key: o.Key, lastModified: o.LastModified })),
			nextContinuationToken: res.NextContinuationToken,
		};
	}
}
