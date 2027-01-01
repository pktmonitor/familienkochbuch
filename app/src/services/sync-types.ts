export type SyncableEntityType =
  | 'recipe'
  | 'family_member'
  | 'member_recipe_preference'
  | 'weekly_plan'
  | 'planned_item'
  | 'week_template'
  | 'cooking_event'
  | 'storage_location'
  | 'product_catalog'
  | 'pantry_item'
  | 'media_asset'
  | 'shared_timer'
  | 'shopping_item'
  | 'shopping_category_order'
  | 'shopping_purchase'
  | 'pantry_stock_movement'
  | 'cooking_pantry_consumption'
  | 'meal_type'
  | 'meal_slot'
  | 'meal_day_skip'
  | 'recipe_category'
  | 'recipe_next_time_note'
  | 'sync_device';

export type SyncOperation = 'upsert' | 'delete';
export type EntitySyncStatus = 'pending' | 'in_flight' | 'synced' | 'conflict';
export type OutboxSyncStatus = 'pending' | 'in_flight' | 'acked' | 'failed';
export type DeviceRole = 'primary' | 'member';
export type DeviceStatus = 'active' | 'revoked';

export interface DevicePermissions {
  read: boolean;
  write: boolean;
  invite: boolean;
  revoke: boolean;
  timer: boolean;
}

export const DEFAULT_PRIMARY_PERMISSIONS: DevicePermissions = {
  read: true,
  write: true,
  invite: true,
  revoke: true,
  timer: true,
};

export const DEFAULT_MEMBER_PERMISSIONS: DevicePermissions = {
  read: true,
  write: true,
  invite: true,
  revoke: true,
  timer: true,
};

export interface SyncGroup {
  id: string;
  name: string;
  epoch: number;
  created_by_device_id: string;
  created_at: string;
  updated_at: string;
}

export interface LocalDeviceIdentity {
  device_id: string;
  device_name: string;
  is_primary: boolean;
  spki_sha256: string;
  public_key_b64: string;
  cert_pem: string;
  group_id: string | null;
  sync_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface SyncDeviceRecord {
  device_id: string;
  group_id: string;
  device_name: string;
  role: DeviceRole;
  permissions: DevicePermissions;
  spki_sha256: string;
  public_key_b64: string;
  cert_pem: string;
  status: DeviceStatus;
  added_at_hlc: string;
  added_by_device_id: string;
  revoked_at_hlc: string | null;
  revoked_by_device_id: string | null;
  signature_b64: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SyncGroupMembership {
  id: string;
  group_id: string;
  device_id: string;
  role: DeviceRole;
  permissions: DevicePermissions;
  status: DeviceStatus;
  epoch: number;
  updated_at_hlc: string;
  created_at: string;
  updated_at: string;
}

export interface SyncEntityMeta {
  entity_type: SyncableEntityType;
  entity_id: string;
  created_at: string;
  updated_at: string;
  updated_by_device_id: string;
  hlc_ts: string;
  version: number;
  sync_status: EntitySyncStatus;
  deleted_at: string | null;
}

export interface SyncOutboxEvent {
  seq: number;
  event_id: string;
  origin_device_id: string;
  origin_seq: number;
  hlc_ts: string;
  entity_type: SyncableEntityType;
  entity_id: string;
  operation: SyncOperation;
  version: number;
  payload_json: string;
  sync_status: OutboxSyncStatus;
  retry_count: number;
  last_attempt_at: string | null;
  created_at: string;
}

export interface SyncTombstone {
  entity_type: SyncableEntityType;
  entity_id: string;
  deleted_at: string;
  deleted_hlc: string;
  origin_device_id: string;
  version: number;
}

export interface SyncConflictRecord {
  id: string;
  entity_type: SyncableEntityType;
  entity_id: string;
  summary: string;
  local_snapshot_json: string;
  remote_snapshot_json: string;
  winner: 'local' | 'remote' | 'merged';
  local_hlc: string;
  remote_hlc: string;
  local_device_id: string;
  remote_device_id: string;
  resolved: boolean;
  created_at: string;
}

export type VersionVector = Record<string, number>;

export interface SharedTimerRecord {
  id: string;
  title: string;
  recipe_id: string | null;
  planned_item_id: string | null;
  duration_ms: number;
  remaining_ms: number;
  state: 'running' | 'paused' | 'completed' | 'cancelled';
  started_at: string;
  target_finished_at: string | null;
  paused_at: string | null;
  completed_at: string | null;
  completion_source: 'auto' | 'manual' | null;
  anchor_hlc: string;
  created_by_device_id: string;
  updated_by_device_id: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export type SyncProgressPhase =
  | 'idle'
  | 'peers-found'
  | 'connecting'
  | 'syncing'
  | 'completed'
  | 'failed';

export interface DiscoveredLanPeer {
  serviceName: string;
  host: string;
  port: number;
  deviceIdPrefix: string;
  deviceName: string;
  groupHash: string;
  mode: 'sync' | 'pair';
  epoch: number;
  deviceId?: string;
}

export interface QrPairingPayload {
  v: 1;
  mode: 'invite' | 'join';
  sessionId: string;
  groupId: string | null;
  groupName?: string;
  senderDeviceId: string;
  senderName: string;
  senderSpkiSha256: string;
  senderPublicKeyB64: string;
  ephPubKeyB64: string;
  pairingSecretB64: string;
  hostHint: string | null;
  port: number;
  expiresAtMs: number;
}
