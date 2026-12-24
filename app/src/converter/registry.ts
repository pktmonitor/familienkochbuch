import { safeUnzip } from './archive';
import { cooklangAdapter } from './adapters/cooklang-adapter';
import { familienkochbuchAdapter } from './adapters/familienkochbuch-adapter';
import { mealieAdapter } from './adapters/mealie-adapter';
import { nextcloudAdapter } from './adapters/nextcloud-adapter';
import { paprikaAdapter } from './adapters/paprika-adapter';
import { recipesageAdapter } from './adapters/recipesage-adapter';
import { schemaOrgAdapter } from './adapters/schema-org-adapter';
import { tandoorAdapter } from './adapters/tandoor-adapter';
import { analyzeBundleQuality, type ExistingRecipeCandidate } from './quality';
import type {
  ConversionPreviewReport,
  ConvertResult,
  ConverterFormatId,
  ConverterInputFile,
  FormatCapabilities,
  QualityIssue,
  RecipeFormatAdapter,
  UniversalRecipeBundle,
} from './types';
import { isZipMagic } from './utils';

/**
 * Reihenfolge ist wichtig: spezifischere Formate vor generischem Schema.org prüfen!
 */
const DEFAULT_ADAPTERS: RecipeFormatAdapter[] = [
  familienkochbuchAdapter,
  paprikaAdapter,
  cooklangAdapter,
  nextcloudAdapter,
  tandoorAdapter,
  mealieAdapter,
  recipesageAdapter,
  schemaOrgAdapter,
];

export class RecipeConverterRegistry {
  private readonly adapters = new Map<ConverterFormatId, RecipeFormatAdapter>();
  private readonly detectionOrder: ConverterFormatId[] = [];

  constructor(initialAdapters: RecipeFormatAdapter[] = DEFAULT_ADAPTERS) {
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }

  public register(adapter: RecipeFormatAdapter): void {
    const id = adapter.capabilities.id;
    this.adapters.set(id, adapter);
    if (!this.detectionOrder.includes(id)) {
      this.detectionOrder.push(id);
    }
  }

  public getAdapter(id: ConverterFormatId): RecipeFormatAdapter | undefined {
    return this.adapters.get(id);
  }

  public listCapabilities(): FormatCapabilities[] {
    return this.detectionOrder
      .map(id => this.adapters.get(id)?.capabilities)
      .filter((c): c is FormatCapabilities => Boolean(c));
  }

  /**
   * Entpackt ZIP-Eingaben (z. B. .zip, .paprikarecipes) sicher auf oberster Ebene,
   * damit Adapter sowohl Einzeldateien als auch komplette Archive und Bilderordner
   * einheitlich verarbeiten können.
   */
  public expandInputs(files: ConverterInputFile[]): {
    files: ConverterInputFile[];
    issues: QualityIssue[];
  } {
    const expanded: ConverterInputFile[] = [];
    const issues: QualityIssue[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      const shouldUnzip =
        (lower.endsWith('.zip') || lower.endsWith('.paprikarecipes')) &&
        isZipMagic(file.bytes);

      if (!shouldUnzip) {
        expanded.push(file);
        continue;
      }

      const unzipped = safeUnzip(file.bytes, { depth: 0, archiveLabel: file.name });
      issues.push(...unzipped.issues);

      // Prüfen, ob das ZIP selbst ein verschachteltes Tandoor-Archiv enthält:
      // safeUnzip liefert die inneren .zip-Dateien direkt an den Tandoor-Adapter weiter!
      const prefix = lower.endsWith('.zip') ? file.path.replace(/\.zip$/i, '') : '';
      for (const entry of unzipped.files) {
        expanded.push({
          ...entry,
          path: prefix ? `${prefix}/${entry.path}` : entry.path,
        });
      }
    }

    return { files: expanded, issues };
  }

  public detectFormat(files: ConverterInputFile[]): ConverterFormatId | null {
    for (const id of this.detectionOrder) {
      const adapter = this.adapters.get(id);
      if (adapter?.canHandle(files)) {
        return id;
      }
    }
    return null;
  }

  public async parseInputs(
    rawFiles: ConverterInputFile[],
    options: {
      sourceFormat?: ConverterFormatId;
      targetFormat?: ConverterFormatId;
      existingRecipes?: ExistingRecipeCandidate[];
    } = {},
  ): Promise<{ bundle: UniversalRecipeBundle; preview: ConversionPreviewReport }> {
    if (rawFiles.length === 0) {
      throw new Error('Keine Dateien für die Konvertierung ausgewählt.');
    }

    const expanded = this.expandInputs(rawFiles);
    const detectedFormat = options.sourceFormat ?? this.detectFormat(expanded.files);
    if (!detectedFormat) {
      throw new Error(
        'Das Rezeptformat konnte nicht automatisch erkannt werden. Bitte wähle das Quellformat manuell aus.',
      );
    }

    const adapter = this.adapters.get(detectedFormat);
    if (!adapter || !adapter.capabilities.canImport) {
      throw new Error(`Import für Format "${detectedFormat}" ist nicht verfügbar.`);
    }

    const parseResult = await adapter.importFiles(expanded.files);
    const preview = analyzeBundleQuality(parseResult.bundle, {
      targetFormat: options.targetFormat,
      existingRecipes: options.existingRecipes,
      initialIssues: [...expanded.issues, ...parseResult.issues],
    });

    return { bundle: parseResult.bundle, preview };
  }

  public async exportBundle(
    bundle: UniversalRecipeBundle,
    targetFormat: ConverterFormatId,
    existingRecipes?: ExistingRecipeCandidate[],
  ): Promise<{ output: ConvertResult['output']; preview: ConversionPreviewReport }> {
    const adapter = this.adapters.get(targetFormat);
    if (!adapter || !adapter.capabilities.canExport || !adapter.exportBundle) {
      throw new Error(`Export für Format "${targetFormat}" ist nicht verfügbar.`);
    }

    const exportResult = await adapter.exportBundle(bundle);
    const preview = analyzeBundleQuality(bundle, {
      targetFormat,
      existingRecipes,
      initialIssues: exportResult.issues,
    });

    return {
      output: exportResult.output,
      preview,
    };
  }

  public async convert(
    rawFiles: ConverterInputFile[],
    targetFormat: ConverterFormatId,
    options: {
      sourceFormat?: ConverterFormatId;
      existingRecipes?: ExistingRecipeCandidate[];
    } = {},
  ): Promise<ConvertResult> {
    const { bundle, preview: importPreview } = await this.parseInputs(rawFiles, {
      sourceFormat: options.sourceFormat,
      targetFormat,
      existingRecipes: options.existingRecipes,
    });

    const { output, preview: exportPreview } = await this.exportBundle(
      bundle,
      targetFormat,
      options.existingRecipes,
    );

    // Import- und Export-Hinweise ohne Duplikate zusammenführen
    const seen = new Set<string>();
    const combinedIssues: QualityIssue[] = [];
    for (const issue of [...importPreview.issues, ...exportPreview.issues]) {
      const key = `${issue.code}|${issue.recipeId ?? ''}|${issue.fieldPath}|${issue.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        combinedIssues.push(issue);
      }
    }

    return {
      sourceFormat: bundle.sourceFormat,
      targetFormat,
      bundle,
      output,
      preview: {
        ...exportPreview,
        sourceFormat: bundle.sourceFormat,
        targetFormat,
        issues: combinedIssues,
      },
    };
  }
}

export const defaultConverterRegistry = new RecipeConverterRegistry();
