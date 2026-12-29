import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findLatestCiDownloadArtifacts,
  getCliCommandForTarget,
  getExpectedOutputFiles,
  getGradleTaskForTarget,
  isAndroidArchivePathAllowed,
  normalizeReleaseTarget,
  type AndroidWorkflowRun,
} from './androidReleaseLogic';

test('normalizeReleaseTarget handles aliases and defaults safely', () => {
  assert.equal(normalizeReleaseTarget('aab'), 'signed_aab');
  assert.equal(normalizeReleaseTarget('signed_aab'), 'signed_aab');
  assert.equal(normalizeReleaseTarget('apk'), 'signed_apk');
  assert.equal(normalizeReleaseTarget('signed_apk'), 'signed_apk');
  assert.equal(normalizeReleaseTarget('unknown'), 'both');
  assert.equal(normalizeReleaseTarget(undefined), 'both');
});

test('getExpectedOutputFiles matches chosen build target', () => {
  const aabFiles = getExpectedOutputFiles('signed_aab');
  assert.ok(aabFiles.includes('Foros-Creation-AI-1.0.0-release.aab'));
  assert.ok(!aabFiles.includes('Foros-Creation-AI-1.0.0-release.apk'));

  const apkFiles = getExpectedOutputFiles('signed_apk');
  assert.ok(apkFiles.includes('Foros-Creation-AI-1.0.0-release.apk'));
  assert.ok(!apkFiles.includes('Foros-Creation-AI-1.0.0-release.aab'));

  const bothFiles = getExpectedOutputFiles('both');
  assert.ok(bothFiles.includes('Foros-Creation-AI-1.0.0-release.apk'));
  assert.ok(bothFiles.includes('Foros-Creation-AI-1.0.0-release.aab'));
});

test('Gradle and CLI command mapping matches release targets', () => {
  assert.equal(getGradleTaskForTarget('signed_aab'), 'generateSignedAab');
  assert.equal(getGradleTaskForTarget('signed_apk'), 'generateSignedApk');
  assert.equal(getGradleTaskForTarget('both'), 'generateSignedRelease');
  assert.equal(getCliCommandForTarget('signed_aab'), './build-signed-release.sh aab');
  assert.equal(getCliCommandForTarget('signed_apk'), './build-signed-release.sh apk');
  assert.equal(getCliCommandForTarget('both'), './build-signed-release.sh both');
});

test('isAndroidArchivePathAllowed blocks secrets and build outputs while keeping project files', () => {
  assert.equal(isAndroidArchivePathAllowed('android-app/app/build.gradle.kts'), true);
  assert.equal(isAndroidArchivePathAllowed('android-app/build-signed-release.sh'), true);
  assert.equal(isAndroidArchivePathAllowed('.github/workflows/android-release.yml'), true);

  assert.equal(isAndroidArchivePathAllowed('android-app/app/build/outputs/apk/app.apk'), false);
  assert.equal(isAndroidArchivePathAllowed('android-app/.gradle/8.9/gc.properties'), false);
  assert.equal(isAndroidArchivePathAllowed('android-app/keystore.properties'), false);
  assert.equal(isAndroidArchivePathAllowed('android-app/foros-release.jks'), false);
  assert.equal(isAndroidArchivePathAllowed('android-app/local.properties'), false);
  assert.equal(isAndroidArchivePathAllowed('../etc/passwd'), false);
});

test('findLatestCiDownloadArtifacts selects non-expired APK, AAB, and bundle artifacts from latest successful run', () => {
  const runs: AndroidWorkflowRun[] = [
    {
      id: 2,
      runNumber: 2,
      status: 'completed',
      conclusion: 'failure',
      event: 'workflow_dispatch',
      headBranch: 'main',
      htmlUrl: 'https://github.com/o/r/actions/runs/2',
      createdAt: '2026-12-29T08:00:00Z',
      updatedAt: '2026-12-29T08:02:00Z',
      artifacts: [],
    },
    {
      id: 1,
      runNumber: 1,
      status: 'completed',
      conclusion: 'success',
      event: 'workflow_dispatch',
      headBranch: 'main',
      htmlUrl: 'https://github.com/o/r/actions/runs/1',
      createdAt: '2026-12-29T07:00:00Z',
      updatedAt: '2026-12-29T07:05:00Z',
      artifacts: [
        { id: 101, name: 'foros-release-apk', sizeInBytes: 25000000, expired: false, createdAt: '2026-12-29T07:05:00Z' },
        { id: 102, name: 'foros-release-aab', sizeInBytes: 21000000, expired: false, createdAt: '2026-12-29T07:05:00Z' },
        { id: 103, name: 'Foros-Creation-AI-Release', sizeInBytes: 46000000, expired: false, createdAt: '2026-12-29T07:05:00Z' },
      ],
    },
  ];

  const resolved = findLatestCiDownloadArtifacts(runs);
  assert.equal(resolved.run?.id, 1);
  assert.equal(resolved.apkArtifact?.id, 101);
  assert.equal(resolved.aabArtifact?.id, 102);
  assert.equal(resolved.bundleArtifact?.id, 103);
  assert.equal(findLatestCiDownloadArtifacts([]).run, null);
});
