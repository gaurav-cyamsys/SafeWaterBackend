const path = require('path');

const DEFAULT_TENANT = 'DEFAULT';

const sanitizeDir = (dir) => {
  if (!dir && dir !== '') {
    return '/';
  }

  let normalized = String(dir).trim().replace(/\\/g, '/');
  if (!normalized.startsWith('/')) {
    normalized = `/${normalized}`;
  }

  normalized = normalized.replace(/\/+$/, '');
  return normalized === '' ? '/' : normalized;
};

const toTenantKey = (tenant) => {
  if (!tenant || typeof tenant !== 'string') {
    return DEFAULT_TENANT;
  }
  const trimmed = tenant.trim();
  return trimmed ? trimmed.toUpperCase() : DEFAULT_TENANT;
};

const computeTenantBaseDir = (tenantKey) => {
  const normalizedTenant = toTenantKey(tenantKey);
  const envKey = `FTP_${normalizedTenant}_BASE_DIR`;
  const tenantSpecificDir = process.env[envKey];

  if (tenantSpecificDir) {
    return sanitizeDir(tenantSpecificDir);
  }

  const baseDir = process.env.FTP_BASE_DIR
    ? sanitizeDir(process.env.FTP_BASE_DIR)
    : '/';

  if (normalizedTenant === DEFAULT_TENANT) {
    return baseDir;
  }

  const joined =
    baseDir === '/'
      ? path.posix.join('/', normalizedTenant)
      : path.posix.join(baseDir, normalizedTenant);

  return sanitizeDir(joined);
};

const resolveTenantInfo = (userLike = {}) => {
  if (userLike.ftpBaseDir) {
    return {
      tenant: toTenantKey(userLike.tenant || userLike.role || DEFAULT_TENANT),
      ftpBaseDir: sanitizeDir(userLike.ftpBaseDir)
    };
  }

  const tenantKey = toTenantKey(userLike.tenant || userLike.role);
  const ftpBaseDir = computeTenantBaseDir(tenantKey);

  return {
    tenant: tenantKey,
    ftpBaseDir
  };
};

module.exports = {
  DEFAULT_TENANT,
  resolveTenantInfo,
  computeTenantBaseDir
};
