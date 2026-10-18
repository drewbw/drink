const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const root = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Release archives and visual QA workspaces contain duplicate app trees and node_modules
// junctions. They are build outputs, not live app sources.
const generated = new RegExp(`^${root}[\\\\/](?:\\.expo-[^\\\\/]+|\\.codex-audit|\\.eas-inspect-tls|release|website)[\\\\/]`);
const current = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(current) ? current : current ? [current] : []), generated];

module.exports = config;
