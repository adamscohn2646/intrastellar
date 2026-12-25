import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CLI_ENTRY = path.resolve(process.cwd(), 'src/cli/intrastellar.ts');

function runCli(args: string[]): string {
  return execFileSync('npx', ['tsx', CLI_ENTRY, ...args], {
    encoding: 'utf-8',
    cwd: process.cwd(),
  });
}

describe('IntraStellar CLI End-to-End', () => {
  it('supports preset, validate, analyze, sky, and randomize on an isolated system file', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intrastellar-cli-'));
    const sysFile = path.join(tmpDir, 'test-system.json');

    try {
      const presetOut = runCli(['preset', 'helios-crown', '--file', sysFile]);
      expect(presetOut).toContain('STABLE (0 errors');
      expect(fs.existsSync(sysFile)).toBe(true);

      const validateJson = JSON.parse(runCli(['validate', '--file', sysFile, '--json']));
      expect(validateJson.isStable).toBe(true);
      expect(validateJson.errorCount).toBe(0);

      const analyzeJson = JSON.parse(
        runCli(['analyze', 'aethelgard-aurelia', '--file', sysFile, '--json'])
      );
      expect(analyzeJson.bodyName).toBe('Aurelia');
      expect(analyzeJson.eclipses.eclipseSeasonsCount).toBe(2);

      const skyJson = JSON.parse(
        runCli(['sky', 'aethelgard-thalassa', '--day', '0', '--lat', '15', '--lon', '0', '--file', sysFile, '--json'])
      );
      expect(skyJson.observerName).toBe('Thalassa');
      expect(skyJson.bodies.some((b: { id: string; aboveHorizon: boolean }) => b.id === 'aethelgard' && b.aboveHorizon)).toBe(true);

      const randOut = runCli(['randomize', '--seed', '2026', '--moons', '24', '--habitable', '4', '--planets', '3', '--file', sysFile]);
      expect(randOut).toContain('STABLE (0 errors');
      const randVal = JSON.parse(runCli(['validate', '--file', sysFile, '--json']));
      expect(randVal.isStable).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
