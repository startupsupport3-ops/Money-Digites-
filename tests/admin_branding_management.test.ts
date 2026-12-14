import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('Logo & Branding Settings UI controls, server RBAC, and magic-byte validation are properly wired', () => {
  const shellSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/MasterAdminShell.tsx'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/BrandingSettingsPanel.tsx'), 'utf8');
  const contextSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/context/FinanceContext.tsx'), 'utf8');
  const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Header.tsx'), 'utf8');

  // Master Admin shell includes Logo & Branding Settings section
  assert.ok(shellSrc.includes('Logo &amp; Branding Settings'));
  assert.ok(shellSrc.includes('master-admin-branding-section'));
  assert.ok(shellSrc.includes('BrandingSettingsPanel'));

  // BrandingSettingsPanel exposes preview, upload/replace, save, and Restore Default TM Cashbook Logo controls
  assert.ok(panelSrc.includes('branding-upload-logo-btn'));
  assert.ok(panelSrc.includes('branding-live-preview'));
  assert.ok(panelSrc.includes('branding-save-btn'));
  assert.ok(panelSrc.includes('branding-reset-logo-btn'));
  assert.ok(panelSrc.includes('Restore Default TM Cashbook Logo'));

  // Sign-in page & Application Header dynamically bind branding.logoUrl and cachedLogoDataUrl
  assert.match(appSrc, /<BrandLogo[\s\S]*logoUrl=\{branding\.logoUrl\}[\s\S]*cachedLogoDataUrl=\{cachedLogoDataUrl\}/);
  assert.match(headerSrc, /<BrandLogo[\s\S]*logoUrl=\{branding\.logoUrl\}[\s\S]*cachedLogoDataUrl=\{cachedLogoDataUrl\}/);

  // FinanceContext restricts branding mutations strictly to Admin sessions & syncs favicon/head
  assert.ok(contextSrc.includes('syncDocumentBrandingHead(branding, cachedLogoDataUrl)'));
  assert.match(contextSrc, /const uploadBrandingLogo = async[\s\S]*accountModeRef\.current !== 'admin'/);
  assert.match(contextSrc, /const saveBranding = async[\s\S]*accountModeRef\.current !== 'admin'/);
  assert.match(contextSrc, /const resetBranding = async[\s\S]*accountModeRef\.current !== 'admin'/);

  // Server checks magic bytes on uploaded PNG/JPEG/WEBP, confines write path, and updates manifest dynamically
  assert.ok(serverSrc.includes('Invalid PNG image file header.'));
  assert.ok(serverSrc.includes('Invalid JPEG image file header.'));
  assert.ok(serverSrc.includes('Invalid WEBP image file header.'));
  assert.ok(serverSrc.includes('buildWebManifestPayload(branding, { hasCustomLogoFile })'));
});

test('Render, Gitignore, and Firebase preservation configuration pass pre-deployment safety checks', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.build, 'vite build');
  assert.equal(pkg.scripts.start, 'tsx server.ts');
  assert.ok(pkg.dependencies.tsx, 'tsx must be in dependencies for npm start on Render');
  assert.ok(pkg.dependencies.express);
  assert.ok(pkg.dependencies.firebase);

  const renderYaml = fs.readFileSync(path.join(ROOT_DIR, 'render.yaml'), 'utf8');
  assert.ok(renderYaml.includes('mountPath: /var/data'));
  assert.ok(renderYaml.includes('healthCheckPath: /api/health'));
  assert.ok(renderYaml.includes('buildCommand: npm install && npm run build'));
  assert.ok(renderYaml.includes('startCommand: npm start'));

  const gitignore = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8');
  assert.ok(gitignore.includes('data/'));
  assert.ok(gitignore.includes('.env*'));
  assert.ok(gitignore.includes('dist/'));
  assert.ok(gitignore.includes('node_modules/'));

  const fbConfig = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8'));
  assert.equal(fbConfig.projectId, 'ai-studio-applet-webapp-20152');
  assert.equal(
    fbConfig.firestoreDatabaseId,
    'ai-studio-kutumbaprivatefa-db991f0b-3548-424c-a4d2-7fd0c5e75b95'
  );
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'firestore.rules')), true);
});
