import {
  computeDatasetFingerprint,
  parseScheduleCsvBundle,
  parseXlsxWorkbookBuffer,
} from '../utils/scheduleSheetParser';
import type { SemesterScheduleDataset } from '../utils/semesterScheduleEngine';

export type WorkerParseRequest =
  | {
      id: number;
      type: 'parse-csv';
      payload: {
        spreadsheetId: string;
        sheetTitle: string;
        scheduleCsv: string;
        teachersCsv?: string;
      };
    }
  | {
      id: number;
      type: 'parse-xlsx';
      payload: {
        spreadsheetId: string;
        preferredGid?: string;
        fallbackTitle?: string;
        xlsxBuffer: ArrayBuffer;
      };
    };

export type WorkerParseResponse =
  | {
      id: number;
      ok: true;
      dataset: SemesterScheduleDataset;
      fingerprint: string;
      resolvedScheduleTabName?: string;
      resolvedTeachersTabName?: string;
    }
  | {
      id: number;
      ok: false;
      errorMessage: string;
    };

const workerCtx = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerParseRequest>) => void) | null;
  postMessage: (message: WorkerParseResponse) => void;
};

workerCtx.onmessage = async (event: MessageEvent<WorkerParseRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'parse-csv') {
      const { dataset, fingerprint } = parseScheduleCsvBundle(req.payload);
      workerCtx.postMessage({
        id: req.id,
        ok: true,
        dataset,
        fingerprint,
      });
      return;
    }

    if (req.type === 'parse-xlsx') {
      const parsed = await parseXlsxWorkbookBuffer(req.payload.xlsxBuffer, {
        spreadsheetId: req.payload.spreadsheetId,
        preferredGid: req.payload.preferredGid,
        fallbackTitle: req.payload.fallbackTitle,
      });
      const fingerprint = computeDatasetFingerprint(parsed.dataset);
      workerCtx.postMessage({
        id: req.id,
        ok: true,
        dataset: parsed.dataset,
        fingerprint,
        resolvedScheduleTabName: parsed.resolvedScheduleTabName,
        resolvedTeachersTabName: parsed.resolvedTeachersTabName,
      });
      return;
    }

    workerCtx.postMessage({
      id: (req as { id: number }).id,
      ok: false,
      errorMessage: 'Jenis tugas worker tidak dikenal.',
    });
  } catch (err) {
    workerCtx.postMessage({
      id: req.id,
      ok: false,
      errorMessage: err instanceof Error ? err.message : 'Gagal mem-parsing data spreadsheet di worker.',
    });
  }
};
