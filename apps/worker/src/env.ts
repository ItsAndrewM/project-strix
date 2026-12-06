import type { ClassifyJob } from "./classify/jobs.ts"
import type { GameDO } from "./game/game-do.ts"
import type { SlicerContainer } from "./slicer/slicer-container.ts"

export interface Env {
  readonly DB: D1Database
  readonly BUCKET: R2Bucket
  readonly AI: Ai
  readonly MEDIA: MediaBinding
  readonly GAME: DurableObjectNamespace<GameDO>
  readonly SLICER: DurableObjectNamespace<SlicerContainer>
  readonly CLASSIFY: Queue<ClassifyJob>
  readonly ACCESS_TEAM_DOMAIN?: string
  readonly ACCESS_AUD?: string
  readonly R2_ACCESS_KEY_ID?: string
  readonly R2_SECRET_ACCESS_KEY?: string
  readonly R2_ENDPOINT?: string
  readonly DATA_GATEWAY_URL?: string
  readonly DATA_GATEWAY_API_KEY?: string
  readonly FIRESTORE_PROJECT_ID?: string
  readonly FIRESTORE_CLIENT_EMAIL?: string
  readonly FIRESTORE_PRIVATE_KEY?: string
  readonly FIXTURES?: "1" | undefined
  readonly FIXTURES_FAIL_PROBE?: "1"
  readonly FIXTURES_NO_SURFACES?: "1" | undefined
  readonly FIXTURES_FAIL_SLICE_AFTER?: string
}
