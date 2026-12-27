const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// Prevent React 19 (used by apps/admin) from leaking into React Native 0.76 (React 18)
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rootReact = escapeRegex(path.resolve(monorepoRoot, 'node_modules/react'));
const rootReactDom = escapeRegex(path.resolve(monorepoRoot, 'node_modules/react-dom'));

config.resolver.blockList = [
  new RegExp(`^${rootReact}[/\\\\].*$`),
  new RegExp(`^${rootReactDom}[/\\\\].*$`),
];

config.resolver.extraNodeModules = {
  react: path.resolve(projectRoot, 'node_modules/react'),
  'react/jsx-runtime': path.resolve(projectRoot, 'node_modules/react/jsx-runtime'),
  'react/jsx-dev-runtime': path.resolve(projectRoot, 'node_modules/react/jsx-dev-runtime'),
};

module.exports = config;
