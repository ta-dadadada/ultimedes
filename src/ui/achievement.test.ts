import { describe, expect, it } from 'vitest';
import { achievementPost } from './achievement';

describe('記録の共有', () => {
  it('両方の投稿画面に確定桁数とゲームのURLだけを渡す', () => {
    const page = new URL('https://example.org/ultimedes/?private=yes#secret');
    const post = achievementPost(2_000_000, false, page);
    expect(post.text).toBe('円周率を小数点以下2,000,000桁まで計算しました！ #ULTIMEDES\nhttps://example.org/ultimedes/');
    for (const url of [post.x, post.bluesky]) {
      expect(new URL(url).searchParams.get('text')).toBe(post.text);
    }
  });

  it('デバッグ記録を区別し、開発用URLを省く', () => {
    const post = achievementPost(1, true, new URL('http://localhost:5173/'));
    expect(post.text).toBe('【デバッグ】円周率を小数点以下1桁まで計算しました！ #ULTIMEDES');
  });
});
