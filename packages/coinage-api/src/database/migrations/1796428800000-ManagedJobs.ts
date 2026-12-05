import { MigrationInterface, QueryRunner } from 'typeorm';

export class ManagedJobs1796428800000 implements MigrationInterface {
    public async up(runner: QueryRunner): Promise<void> {
        await runner.query(`
            CREATE TABLE job_queue (
                scope text PRIMARY KEY, paused boolean NOT NULL DEFAULT false,
                actor integer, block_code text, resume_after timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
            );
            INSERT INTO job_queue(scope) VALUES ('installation');
            CREATE TABLE job (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type text NOT NULL CHECK (type IN ('RECEIPT_PROCESSING')),
                target_id integer NOT NULL, revision text, requested_by integer,
                retry_of_job_id uuid REFERENCES job ON DELETE SET NULL, request_key uuid,
                provider text NOT NULL, model text NOT NULL, config jsonb NOT NULL,
                status text NOT NULL CHECK (status IN ('QUEUED','RUNNING','CANCELLING','CANCELLED','WAITING_RETRY','BLOCKED','FAILED','SUCCEEDED','TIMED_OUT','INTERRUPTED')),
                stage text NOT NULL, completed_units integer NOT NULL DEFAULT 0, total_units integer,
                created_at timestamptz(3) NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
                started_at timestamptz, finished_at timestamptz, deadline_at timestamptz, next_run_at timestamptz,
                heartbeat_at timestamptz, lease_until timestamptz, attempt_id uuid, attempt_count integer NOT NULL DEFAULT 0,
                calls integer NOT NULL DEFAULT 0, version integer NOT NULL DEFAULT 1, code text,
                cancelled_by integer, cancel_requested_at timestamptz, cancel_reason text
            );
            CREATE UNIQUE INDEX job_active_target ON job(type,target_id)
                WHERE status IN ('QUEUED','RUNNING','CANCELLING','BLOCKED','WAITING_RETRY');
            CREATE UNIQUE INDEX job_request ON job(requested_by,request_key);
            CREATE INDEX job_history ON job(requested_by,created_at DESC,id DESC);
            CREATE INDEX job_dispatch ON job(status,next_run_at,created_at);
            CREATE TABLE job_attempt (
                id uuid PRIMARY KEY, job_id uuid NOT NULL REFERENCES job ON DELETE CASCADE,
                number integer NOT NULL, worker_id uuid NOT NULL, heartbeat_at timestamptz NOT NULL,
                lease_until timestamptz NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
                outcome text, code text, calls integer NOT NULL DEFAULT 0, reports integer NOT NULL DEFAULT 0, reported_tokens integer,
                input_tokens integer,output_tokens integer,reasoning_tokens integer,
                usage_complete boolean NOT NULL DEFAULT false, remote_stop_status text NOT NULL DEFAULT 'NOT_STARTED',
                UNIQUE(job_id,number)
            );
            ALTER TABLE receipt ADD COLUMN ai_job_id uuid REFERENCES job ON DELETE SET NULL, ADD COLUMN review_revision uuid;
            -- No historical row has an authorized provider snapshot. Keep checkpoints and require explicit recovery.
            WITH legacy AS (
                INSERT INTO job(type,target_id,revision,provider,model,config,status,stage,code,finished_at)
                SELECT 'RECEIPT_PROCESSING',id,image_hash,'unconfigured','',
                    '{"schemaVersion":1,"maxAttempts":1,"budget":0,"deadlineMs":600000}',
                    CASE WHEN processing_status = 'PROCESSING' THEN 'INTERRUPTED' ELSE 'BLOCKED' END,
                    CASE WHEN jsonb_typeof(ai_extracted_data->'raw') = 'object' THEN 'MATCHING' ELSE 'EXTRACTION' END,
                    'LEGACY_REVIEW_REQUIRED',CASE WHEN processing_status = 'PROCESSING' THEN now() END
                FROM receipt WHERE processing_status IN ('PENDING','EXTRACTED','PROCESSING')
                ON CONFLICT DO NOTHING RETURNING id,target_id,stage
            ) UPDATE receipt r SET ai_job_id=legacy.id,review_revision=legacy.id,
                processing_status=CASE WHEN processing_status<>'PROCESSING' THEN processing_status
                    WHEN legacy.stage='MATCHING' THEN 'EXTRACTED' ELSE 'ERROR' END
                FROM legacy WHERE r.id=legacy.target_id;
        `);
    }

    public async down(runner: QueryRunner): Promise<void> {
        await runner.query('ALTER TABLE receipt DROP COLUMN ai_job_id, DROP COLUMN review_revision; DROP TABLE job_attempt, job, job_queue');
    }
}
