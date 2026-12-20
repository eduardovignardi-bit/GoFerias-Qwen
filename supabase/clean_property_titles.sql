UPDATE public.properties AS propriedade
SET title = COALESCE(
  (
    SELECT string_agg(btrim(segmento), ' · ' ORDER BY ordem)
    FROM unnest(regexp_split_to_array(propriedade.title, '·'))
      WITH ORDINALITY AS segmentos(segmento, ordem)
    WHERE btrim(segmento) <> ''
      AND btrim(segmento) !~* '^★[[:space:]]*([0-9]+([.,][0-9]+)?|novidade)([[:space:]].*)?$'
  ),
  'Imóvel para temporada'
)
WHERE propriedade.title LIKE '%★%'
  AND EXISTS (
    SELECT 1
    FROM unnest(regexp_split_to_array(propriedade.title, '·')) AS segmentos(segmento)
    WHERE btrim(segmento) ~* '^★[[:space:]]*([0-9]+([.,][0-9]+)?|novidade)([[:space:]].*)?$'
  );
