/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: チャンネルに連合用のハッシュタグを設定できるようにする(設定したチャンネルの投稿は、タグを付けて連合する)
export class ChannelFederationTag1791992907383 {
    name = 'ChannelFederationTag1791992907383';

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE "channel" ADD "federationTag" character varying(64)`);
        await queryRunner.query(`COMMENT ON COLUMN "channel"."federationTag" IS 'The hashtag (after "juice_channel_") added to federated notes of the channel. null means notes are not federated (JUICE).'`);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE "channel" DROP COLUMN "federationTag"`);
    }
};
