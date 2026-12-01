-- Cruzamento de linha agora aceita varias linhas por regra (configuration.lines,
-- cada uma com {line,direction}), em vez de uma linha so (configuration.line/.direction).
-- Validador e agente local aceitam ambos os formatos de leitura; esta migracao so
-- normaliza os dados existentes pro formato novo.
UPDATE ops.video_intelligence_rules
SET configuration = (configuration - 'line' - 'direction') || jsonb_build_object(
 'lines', jsonb_build_array(jsonb_build_object('line', configuration->'line', 'direction', configuration->>'direction'))
)
WHERE type='line_crossing' AND configuration ? 'line' AND NOT (configuration ? 'lines');
