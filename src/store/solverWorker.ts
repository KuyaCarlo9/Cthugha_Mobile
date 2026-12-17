import { solve } from "../engine/index";
import type { AFSSResult, ProjectInput } from "../schema/afss.schema";

export interface SolverWorkerRequest {
  requestId: number;
  projectInput: ProjectInput;
}

export interface SolverWorkerResponse {
  requestId: number;
  result: AFSSResult;
}

interface WorkerGlobalLike {
  onmessage: ((event: MessageEvent<SolverWorkerRequest>) => void) | null;
  postMessage: (message: SolverWorkerResponse) => void;
}

const workerScope = globalThis as unknown as WorkerGlobalLike;

workerScope.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  if (!event.data || typeof event.data.requestId !== "number") {
    return;
  }
  const { requestId, projectInput } = event.data;
  const result = solve(projectInput);
  workerScope.postMessage({ requestId, result });
};
