// script.js - Schema Markup Tester: JSON-LD & Structured Data Validator
(function () {
    // DOM elements
    const schemaInput = document.getElementById('schemaInput');
    const validateBtn = document.getElementById('validateBtn');
    const clearBtn = document.getElementById('clearBtn');
    const sampleBtn = document.getElementById('sampleBtn');
    const resultContainer = document.getElementById('resultContainer');
    const resultBadge = document.getElementById('resultBadge');
    const charCountSpan = document.getElementById('charCount');
    const downloadSection = document.getElementById('downloadSection');
    const downloadReportBtn = document.getElementById('downloadReportBtn');

    let lastValidationReport = null; // store latest report for download

    // Helper: update character count
    function updateCharCount() {
        const len = schemaInput.value.length;
        charCountSpan.innerText = `${len} character${len !== 1 ? 's' : ''}`;
    }

    // Clear editor
    clearBtn.addEventListener('click', () => {
        schemaInput.value = '';
        updateCharCount();
        resetResultsToPlaceholder();
        lastValidationReport = null;
        downloadSection.style.display = 'none';
        setBadgeStatus('idle', 'Ready');
    });

    // Load sample schema (JSON-LD article + product mix)
    sampleBtn.addEventListener('click', () => {
        const sampleSchema = `{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "DeepSeek AI Advances in Schema Markup",
  "author": {
    "@type": "Person",
    "name": "Alex Rivera",
    "url": "https://example.com/alex"
  },
  "datePublished": "2025-03-20",
  "publisher": {
    "@type": "Organization",
    "name": "Schema Tester Labs",
    "logo": {
      "@type": "ImageObject",
      "url": "https://example.com/logo.png"
    }
  },
  "mainEntityOfPage": "https://example.com/article",
  "keywords": "schema, SEO, JSON-LD"
}`;
        schemaInput.value = sampleSchema;
        updateCharCount();
        // optional auto validation? we let user click validate, but sample loads ready.
        resetResultsToPlaceholder();
        setBadgeStatus('idle', 'Ready (sample loaded)');
        lastValidationReport = null;
        downloadSection.style.display = 'none';
    });

    // reset output area to placeholder
    function resetResultsToPlaceholder() {
        resultContainer.innerHTML = `
            <div class="placeholder-message">
                <i class="fas fa-code fa-3x"></i>
                <p>Waiting for validation...</p>
                <small>Click "Validate Schema" to analyze structured data</small>
            </div>
        `;
    }

    function setBadgeStatus(type, message) {
        let badgeClass = 'status-badge';
        if (type === 'success') badgeClass += ' success';
        else if (type === 'error') badgeClass += ' error';
        else if (type === 'warning') badgeClass += ' warning';
        else badgeClass += ' idle';
        resultBadge.innerHTML = `<span class="${badgeClass}">${message}</span>`;
    }

    // Main validation orchestrator
    function validateSchemaMarkup() {
        const rawText = schemaInput.value.trim();
        if (!rawText) {
            showErrorResult('Empty input', 'Please paste or write schema markup (JSON-LD recommended).');
            setBadgeStatus('error', 'Empty input');
            downloadSection.style.display = 'none';
            lastValidationReport = null;
            return;
        }

        // Attempt to extract and parse JSON-LD (primary standard)
        let extractedJsonLd = null;
        let parseErrors = [];
        let validatedTypes = [];

        // 1) Try to detect JSON-LD object: either whole input is JSON, or contains script tag?
        // We treat whole input as potential JSON-LD + also try to extract from <script type="application/ld+json"> tags
        let jsonLdCandidates = [];
        // detect script blocks
        const scriptRegex = /<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
        let match;
        let foundScriptBlocks = false;
        while ((match = scriptRegex.exec(rawText)) !== null) {
            foundScriptBlocks = true;
            const content = match[1].trim();
            if (content) jsonLdCandidates.push(content);
        }
        // if no script tags, check if the whole input is a valid JSON object (maybe pure json-ld)
        if (!foundScriptBlocks) {
            // check if trimmed string looks like JSON object/array
            if ((rawText.startsWith('{') && rawText.endsWith('}')) || (rawText.startsWith('[') && rawText.endsWith(']'))) {
                jsonLdCandidates.push(rawText);
            } else {
                // maybe microdata/rdfa? but we still attempt to detect any JSON inside
                // optional: attempt to find JSON object via regex { ... } (simple but robust)
                const jsonObjRegex = /(\{(?:[^{}]|(?:\{(?:[^{}]|(?:\{[^{}]*\}))*\}))*\})/g;
                let objMatch;
                while ((objMatch = jsonObjRegex.exec(rawText)) !== null) {
                    let potential = objMatch[0];
                    if (potential.length > 5) jsonLdCandidates.push(potential);
                }
            }
        }

        // deduplicate candidates
        jsonLdCandidates = [...new Set(jsonLdCandidates)];

        let parsedSchemas = [];
        if (jsonLdCandidates.length > 0) {
            for (let candidate of jsonLdCandidates) {
                try {
                    const parsed = JSON.parse(candidate);
                    // ensure it has @context or @type (schema hint)
                    if (parsed && (parsed['@context'] || parsed['@type'])) {
                        parsedSchemas.push(parsed);
                    } else if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
                        // might be valid schema but missing explicit @context? we add warning but still treat as schema candidate
                        parsedSchemas.push({ data: parsed, missingContext: true });
                    } else {
                        parsedSchemas.push(parsed);
                    }
                } catch (e) {
                    parseErrors.push(`JSON parse error: ${e.message} for snippet: ${candidate.substring(0, 80)}`);
                }
            }
        }

        // Also attempt Microdata extraction: basic scanning for itemscope/itemtype and properties
        const microdataBlocks = extractMicrodataBasic(rawText);
        const rdfaBlocks = extractRdfaBasic(rawText);

        // Build final validation report
        const report = {
            timestamp: new Date().toISOString(),
            summary: { validSchemas: 0, warnings: 0, errors: parseErrors.length },
            jsonLd: { count: parsedSchemas.length, items: [] },
            microdata: microdataBlocks,
            rdfa: rdfaBlocks,
            parseErrors: parseErrors,
            rawInputLength: rawText.length
        };

        // Process each JSON-LD entity
        for (let idx = 0; idx < parsedSchemas.length; idx++) {
            const schema = parsedSchemas[idx];
            let valid = true;
            let warnings = [];
            let typeInfo = 'Unknown';
            let contextOk = true;

            if (schema && typeof schema === 'object') {
                typeInfo = schema['@type'] || (schema.type ? schema.type : 'No @type');
                if (!schema['@context'] && !schema.missingContext) {
                    if (!schema['@context'] && !schema.context) {
                        warnings.push('Missing @context property. Schema.org context is recommended.');
                        contextOk = false;
                    }
                }
                // check for known schema types? just basic validation
                if (typeInfo && typeof typeInfo === 'string' && !typeInfo.includes('http') && !typeInfo.includes('Schema')) {
                    // fine, might be local type
                }
                // Additional semantic hints: check if headline/name present for some types
                if (typeInfo === 'Article' && !schema.headline && !schema.name) {
                    warnings.push('Article type without headline or name property may be incomplete.');
                }
                if (typeInfo === 'Product' && !schema.name) {
                    warnings.push('Product missing "name" property.');
                }
                if (typeInfo === 'Organization' && !schema.name) {
                    warnings.push('Organization missing "name".');
                }
                if (schema['@type'] === 'Person' && !schema.name) {
                    warnings.push('Person missing "name".');
                }
            } else {
                valid = false;
                warnings.push('Invalid schema structure: not a valid object.');
            }

            report.jsonLd.items.push({
                index: idx,
                valid: valid,
                type: typeInfo,
                contextPresent: contextOk,
                warnings: warnings,
                rawPreview: JSON.stringify(schema, null, 2).substring(0, 800)
            });
            if (valid && warnings.length === 0) report.summary.validSchemas++;
            if (warnings.length > 0) report.summary.warnings += warnings.length;
        }

        if (microdataBlocks.length > 0) {
            report.summary.validSchemas += microdataBlocks.length;
        }
        if (rdfaBlocks.length > 0) {
            report.summary.validSchemas += rdfaBlocks.length;
        }

        if (parsedSchemas.length === 0 && microdataBlocks.length === 0 && rdfaBlocks.length === 0 && parseErrors.length === 0) {
            report.summary.errors += 1;
            report.parseErrors.push('No valid Schema.org markup detected. Provide JSON-LD, Microdata, or RDFa.');
        }

        lastValidationReport = report;
        renderResultReport(report);
        downloadSection.style.display = 'flex';
        setBadgeStatus(report.summary.validSchemas > 0 ? 'success' : (report.parseErrors.length > 0 ? 'error' : 'warning'),
            `Found ${report.summary.validSchemas} valid schema item(s) | ${report.summary.warnings} warnings`);
    }

    // Basic Microdata extractor (itemscope/itemtype)
    function extractMicrodataBasic(html) {
        const results = [];
        const itemscopeRegex = /<[^>]*\bitemscope\b[^>]*\bitemtype\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/[^>]+>/gi;
        let match;
        while ((match = itemscopeRegex.exec(html)) !== null) {
            const schemaType = match[1];
            const innerHtml = match[2].substring(0, 300);
            results.push({
                type: 'Microdata',
                itemtype: schemaType,
                snippet: innerHtml.trim(),
                note: 'Basic extraction: inspect properties manually.'
            });
        }
        if (results.length === 0 && html.includes('itemscope')) {
            results.push({ type: 'Microdata', note: 'Potential microdata detected but incomplete pattern.' });
        }
        return results;
    }

    function extractRdfaBasic(html) {
        const results = [];
        const typeofRegex = /<[^>]*\btypeof\s*=\s*["']([^"']+)["'][^>]*>/gi;
        let match;
        while ((match = typeofRegex.exec(html)) !== null) {
            results.push({
                type: 'RDFa',
                typeofValue: match[1],
                hint: 'RDFa Lite detected with typeof attribute.'
            });
        }
        if (html.includes('vocab') && html.includes('typeof')) results.push({ type: 'RDFa', note: 'RDFa vocab hints present.' });
        return results;
    }

    // Render report UI
    function renderResultReport(report) {
        resultContainer.innerHTML = '';
        if (report.parseErrors && report.parseErrors.length > 0) {
            const errorDiv = document.createElement('div');
            errorDiv.className = 'result-card error-card';
            errorDiv.innerHTML = `<h4><i class="fas fa-exclamation-triangle"></i> Parse Errors</h4><ul class="list-details">${report.parseErrors.map(e => `<li>⚠️ ${escapeHtml(e)}</li>`).join('')}</ul>`;
            resultContainer.appendChild(errorDiv);
        }

        if (report.jsonLd.items.length > 0) {
            const jsonCard = document.createElement('div');
            jsonCard.className = 'result-card';
            jsonCard.innerHTML = `<h4><i class="fas fa-code"></i> JSON-LD Schema (${report.jsonLd.items.length})</h4>`;
            for (let item of report.jsonLd.items) {
                const itemDiv = document.createElement('div');
                itemDiv.style.marginBottom = '12px';
                itemDiv.style.borderTop = '1px solid #ecf3f9';
                itemDiv.style.paddingTop = '8px';
                let warnHtml = item.warnings.map(w => `<li>⚠️ ${escapeHtml(w)}</li>`).join('');
                itemDiv.innerHTML = `
                    <strong>${escapeHtml(item.type)}</strong> ${item.valid ? '✅' : '❌'} 
                    ${!item.contextPresent ? '<span style="color:#b9651a;">(missing @context)</span>' : ''}
                    ${item.warnings.length ? `<ul class="list-details" style="margin-top:6px">${warnHtml}</ul>` : ''}
                    <pre class="json-block">${escapeHtml(item.rawPreview.length > 500 ? item.rawPreview.substring(0, 500) + '…' : item.rawPreview)}</pre>
                `;
                jsonCard.appendChild(itemDiv);
            }
            resultContainer.appendChild(jsonCard);
        }

        if (report.microdata.length) {
            const microCard = document.createElement('div');
            microCard.className = 'result-card info-card';
            microCard.innerHTML = `<h4><i class="fas fa-tags"></i> Microdata Detected (${report.microdata.length})</h4>`;
            report.microdata.forEach(m => {
                microCard.innerHTML += `<div><strong>Itemtype:</strong> ${escapeHtml(m.itemtype || '?')}<br/><small>${escapeHtml(m.snippet || m.note || '')}</small></div><hr style="margin:8px 0"/>`;
            });
            resultContainer.appendChild(microCard);
        }

        if (report.rdfa.length) {
            const rdfaCard = document.createElement('div');
            rdfaCard.className = 'result-card info-card';
            rdfaCard.innerHTML = `<h4><i class="fas fa-globe"></i> RDFa Hints (${report.rdfa.length})</h4>`;
            report.rdfa.forEach(r => {
                rdfaCard.innerHTML += `<div><code>${escapeHtml(r.typeofValue || r.note)}</code></div>`;
            });
            resultContainer.appendChild(rdfaCard);
        }

        if (report.jsonLd.items.length === 0 && report.microdata.length === 0 && report.rdfa.length === 0 && (!report.parseErrors || report.parseErrors.length === 0)) {
            resultContainer.innerHTML = `<div class="result-card warning-card"><h4>⚠️ No structured data recognized</h4><p>We couldn't detect valid JSON-LD, Microdata or RDFa. Please provide proper Schema markup.</p></div>`;
        } else if (report.jsonLd.items.length === 0 && report.microdata.length === 0 && report.rdfa.length === 0 && report.parseErrors.length) {
            // already added errors
        }
    }

    function escapeHtml(str) {
        if (!str) return '';
        return str.replace(/[&<>]/g, function (m) {
            if (m === '&') return '&amp;';
            if (m === '<') return '&lt;';
            if (m === '>') return '&gt;';
            return m;
        }).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, function (c) {
            return c;
        });
    }

    // Download report as JSON
    function downloadReport() {
        if (!lastValidationReport) {
            alert('No validation report available. Please validate schema first.');
            return;
        }
        const dataStr = JSON.stringify(lastValidationReport, null, 2);
        const blob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `schema-report-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    validateBtn.addEventListener('click', validateSchemaMarkup);
    downloadReportBtn.addEventListener('click', downloadReport);
    schemaInput.addEventListener('input', updateCharCount);
    updateCharCount();
    resetResultsToPlaceholder();
})();