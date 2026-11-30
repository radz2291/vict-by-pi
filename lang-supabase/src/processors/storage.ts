// ============================================================
// STORAGE PROCESSOR — File operations on Supabase Storage
// ============================================================
//
// Maps 14 storage operations to Supabase JS client methods.
// Template resolution for dynamic paths and bucket names.
// Error routing to error wires.

import type { EngineNode, ProcessResult, Target } from '@vict/engine';
import type { SupabaseContext, StorageResult } from '../types.js';
import { resolveTemplates } from '../resolve-templates.js';

export async function processStorage(
  node: EngineNode,
  payload: any,
  ctx: SupabaseContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  const config = piece.properties;

  // Resolve templates
  const bucket = resolveTemplates(config.bucket, payload);
  const path = resolveTemplates(config.path ?? '', payload);
  const op = config.op;

  if (!op) {
    const result: StorageResult = { data: null, error: 'Missing required property: op' };
    return { result, targets: [] };
  }

  try {
    if (ctx.offline || !ctx.client) {
      return handleOfflineStorage(node.id, op, bucket, path, ctx);
    }

    const storageRef = ctx.client.storage.from(bucket);
    let result: StorageResult;

    switch (op) {
      case 'upload': {
        const fileBody = payload.file ?? payload;
        const uploadOptions: any = {};
        if (config.contentType) uploadOptions.contentType = config.contentType;
        if (config.upsert) uploadOptions.upsert = true;
        const { data, error } = await storageRef.upload(path, fileBody, uploadOptions);
        result = { data: data?.path ?? data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'download': {
        const { data, error } = await storageRef.download(path);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'list': {
        const listOptions: any = {};
        if (config.limit) listOptions.limit = Number(config.limit);
        if (config.offset) listOptions.offset = Number(config.offset);
        if (config.sortBy) listOptions.sortBy = config.sortBy;
        if (config.search) listOptions.search = config.search;
        const { data, error } = await storageRef.list(path || undefined, listOptions);
        result = {
          data: data ?? [],
          path,
          metadata: { count: data?.length ?? 0 },
          ...(error ? { error: error.message } : {}),
        };
        break;
      }
      case 'list-v2': {
        const listOpts: any = {};
        if (payload?.prefix) listOpts.prefix = payload.prefix;
        if (config.limit) listOpts.limit = Number(config.limit);
        if (payload?.cursor) listOpts.cursor = payload.cursor;
        const { data, error } = await storageRef.listV2(listOpts);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'remove': {
        const { data, error } = await storageRef.remove([path]);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'move': {
        const fromPath = resolveTemplates(payload?.from ?? '', payload);
        const toPath = resolveTemplates(payload?.to ?? '', payload);
        const { data, error } = await storageRef.move(fromPath, toPath);
        result = { data, path: `${fromPath} → ${toPath}`, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'copy': {
        const fromPath = resolveTemplates(payload?.from ?? '', payload);
        const toPath = resolveTemplates(payload?.to ?? '', payload);
        const { data, error } = await storageRef.copy(fromPath, toPath);
        result = { data, path: `${fromPath} → ${toPath}`, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'exists': {
        const { data, error } = await storageRef.exists(path);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'info': {
        const { data, error } = await storageRef.info(path);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'signed-url': {
        const expiresIn = Number(config.expiresIn ?? 3600);
        const { data, error } = await storageRef.createSignedUrl(path, expiresIn);
        result = {
          data: data?.signedUrl ?? data,
          path,
          metadata: { expiresIn },
          ...(error ? { error: error.message } : {}),
        };
        break;
      }
      case 'signed-urls': {
        const expiresIn = Number(config.expiresIn ?? 3600);
        const paths = payload?.paths ?? [path];
        const { data, error } = await storageRef.createSignedUrls(paths, expiresIn);
        result = { data, path, metadata: { expiresIn }, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'public-url': {
        const { data } = storageRef.getPublicUrl(path);
        result = { data: data?.publicUrl ?? data, path };
        break;
      }
      case 'signed-upload-url': {
        const { data, error } = await storageRef.createSignedUploadUrl(path);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      case 'upload-to-signed-url': {
        const token = payload?.token ?? '';
        const fileBody = payload.file ?? payload;
        const { data, error } = await storageRef.uploadToSignedUrl(path, token, fileBody);
        result = { data, path, ...(error ? { error: error.message } : {}) };
        break;
      }
      default: {
        result = { data: null, error: `Unknown storage op: ${op}` };
      }
    }

    // If result has an error, check for error wires
    if (result.error) {
      const outgoing = ctx.getOutgoing(node.id);
      const errorWires = outgoing.filter(
        e => e.properties?.error === true || e.properties?.error === 'true'
      );

      if (errorWires.length > 0) {
        const errorSignal = {
          pieceId: node.id,
          error: result.error,
          payload,
          timestamp: new Date().toISOString(),
        };
        return {
          result: errorSignal,
          targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
        };
      }
    }

    const targets = buildStorageTargets(node.id, result, ctx);
    return { result, targets };

  } catch (err) {
    return handleStorageError(node.id, payload, err, ctx);
  }
}

function handleOfflineStorage(
  pieceId: string,
  op: string,
  bucket: string,
  path: string,
  ctx: SupabaseContext
): ProcessResult {
  const result: StorageResult = { data: null, path: path || 'offline' };
  if (op === 'public-url') {
    result.data = `http://localhost:54321/storage/v1/object/public/${bucket}/${path}`;
  }
  const targets = buildStorageTargets(pieceId, result, ctx);
  return { result, targets };
}

function handleStorageError(
  pieceId: string,
  payload: any,
  err: any,
  ctx: SupabaseContext
): ProcessResult {
  const errorMessage = err instanceof Error ? err.message : String(err);

  const outgoing = ctx.getOutgoing(pieceId);
  const errorWires = outgoing.filter(
    e => e.properties?.error === true || e.properties?.error === 'true'
  );

  if (errorWires.length > 0) {
    const errorSignal = {
      pieceId,
      error: errorMessage,
      payload,
      timestamp: new Date().toISOString(),
    };
    return {
      result: errorSignal,
      targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
    };
  }

  const result: StorageResult = { data: null, error: errorMessage };
  const targets = buildStorageTargets(pieceId, result, ctx);
  return { result, targets };
}

function buildStorageTargets(
  pieceId: string,
  result: StorageResult,
  ctx: SupabaseContext
): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);
  return outgoing
    .filter(edge => !(edge.properties?.error === true || edge.properties?.error === 'true'))
    .map(edge => ({ edgeId: edge.id, payload: result }));
}