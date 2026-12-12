# Fox 马赛克标注

给 `fox-public-gitlab` 里的游戏图片手动涂抹马赛克区域的小工具。独立项目，不改站点代码，只把结果同步到：

```
C:\telegram\fox-public-gitlab\data\mosaic.json
```

## 启动

需要 Node.js 20+。

双击 **`start.bat`**，或在本目录运行：

```powershell
node server.mjs
```

浏览器会自动打开 <http://127.0.0.1:47821/>。如果 47821 被占用：

```powershell
$env:PORT=47822; node server.mjs
```

项目默认读取 `..\fox-public-gitlab`；如果目录不同：

```powershell
$env:FOX_PROJECT='D:\path\to\fox-public-gitlab'; node server.mjs
```

## 用法

1. 左侧选择游戏。
2. 点封面或画廊缩略图进入大图。
3. 调整「粗细」和「密度」，按住鼠标涂抹需要打码的位置；可以反复叠加。
4. 勾选「预览马赛克」查看像素化效果。
5. 点「保存这张」→ 自动写入 `data/mosaic.json`。
6. 所有游戏标完后，右上角「保存并同步」再确认一次。

- 粗细是笔刷直径，按原图宽度百分比算
- 密度是马赛克块大小，按原图宽度百分比算；越大块越粗
- 每一笔单独记录，撤销会删掉最后一笔

## 数据结构

```json
{
  "games": {
    "game-id": {
      "cover": [
        {
          "size": 5,
          "density": 4,
          "points": [[25.5, 61.2], [26.1, 61.8]]
        }
      ],
      "gallery": [
        [{ "size": 4, "density": 3, "points": [[30, 40], [31, 41]] }],
        [],
        []
      ]
    }
  }
}
```

- `cover`：封面上的笔画数组
- `gallery`：与 `data/catalog.json` 的 `gallery` 索引对应；空数组表示该图不标
- 每个笔画包含 `size`、`density` 和按顺序记录的 `points`（原图百分比）
- 没有标注的图片不会出现在 `mosaic.json` 里
- 每次保存会把上一版备份成 `data/mosaic.backup.json`

## 注意

- 工具只写 `data/mosaic.json`，不会改 `catalog.json`、图片或站点代码。
- 浏览器需要能直接访问 DLsite / Steam 的图片 CDN。
- 端口只绑定 `127.0.0.1`，不对外网开放。
