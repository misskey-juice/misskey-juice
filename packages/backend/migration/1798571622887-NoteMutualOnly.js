/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「相互のみ」(投稿した時点で相互フォローの人だけに見える指名のノート)で投稿したかどうか
export class NoteMutualOnly1798571622887 {
    name = 'NoteMutualOnly1798571622887';

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE "note" ADD "isMutualOnly" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`COMMENT ON COLUMN "note"."isMutualOnly" IS 'Whether this note was posted to the mutual followers of the author at that time (JUICE).'`);
        await queryRunner.query(`ALTER TABLE "note_draft" ADD "isMutualOnly" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`COMMENT ON COLUMN "note_draft"."isMutualOnly" IS 'Whether this note draft is posted to the mutual followers of the author (JUICE).'`);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE "note_draft" DROP COLUMN "isMutualOnly"`);
        await queryRunner.query(`ALTER TABLE "note" DROP COLUMN "isMutualOnly"`);
    }
};
