const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const root = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Release archives and visual QA workspaces contain duplicate app trees and node_modules
// junctions. They are build outputs, not live app sources.
const generated = new RegExp(`^${root}[\\\\/](?:\\.expo-[^\\\\/]+|\\.codex-audit|\\.eas-inspect-tls|\\.qa|android|builds|release|website)[\\\\/]`);
const current = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(current) ? current : current ? [current] : []), generated];

if (process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' || process.env.EXPO_PUBLIC_PREVIEW_REVISION) {
  const previousMiddleware = config.server.enhanceMiddleware;
  config.server.enhanceMiddleware = (middleware, server) => {
    let next = previousMiddleware ? previousMiddleware(middleware, server) : middleware;
    if (process.env.EXPO_PUBLIC_MOTION_AUDIT === '1') next = require('./scripts/motion-audit-middleware.cjs')(next, __dirname);
    if (process.env.EXPO_PUBLIC_PREVIEW_REVISION) next = require('./scripts/preview-revision-middleware.cjs')(next, __dirname);
    return next;
  };
}

module.exports = config;
