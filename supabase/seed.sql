-- Findia 初期データ (任意)
-- 開発用 seed。本番は不要。

-- サンプル AI キャッシュ (動作確認用)
INSERT INTO public.ai_cache (species_key, title, ai_comment, genre, auto_tags)
VALUES
  (
    'plant_cherry_blossom_somei_yoshino',
    'ソメイヨシノ',
    E'桜の代表格。明治時代に東京で作られた園芸品種で、全国に植えられています。\n接ぎ木で増やされるため、同じクローンが多いのが特徴です。',
    'plant',
    ARRAY['植物', 'バラ科', '春', '東京都']
  ),
  (
    'bird_sparrow_tree_sparrow',
    'スズメ',
    E'日本で最もよく見られる小鳥。頬の黒い斑点が特徴で、人家の近くに巣を作ります。\n雑食性で、穀物から虫まで幅広く食べます。',
    'bird',
    ARRAY['鳥類', '留鳥', '都市']
  )
ON CONFLICT (species_key) DO NOTHING;
