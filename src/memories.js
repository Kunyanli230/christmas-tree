// 修改这里可设置每台设备首次打开相册时看到的内容。
const photo = (name) => `${import.meta.env.BASE_URL}photos/${name}.webp`;

const originalMemories = [
  { image: photo('winter-street'), title: '雪落在灯亮时', description: '那晚街灯早早亮了。我们踩着新雪往前走，谁也没有催着回家。' },
  { image: photo('tree-lights'), title: '一起点亮圣诞树', description: '灯串绕到最后一圈时，才发现每个人都在等同一颗星亮起来。' },
  { image: photo('hot-chocolate'), title: '热可可的温度', description: '玻璃起雾，杯子烫手。窗外越冷，越舍不得离开这张小桌。' },
  { image: photo('snow-cabin'), title: '雪里的小屋', description: '一路上只有雪落的声音。直到远远看见窗里的一点暖光。' },
  { image: photo('warm-window'), title: '街角的暖光', description: '那扇橱窗我们经过了很多次，冬夜里才第一次停下来看。' },
  { image: photo('christmas-gifts'), title: '留给你的礼物', description: '蝴蝶结有些歪，纸上留着折痕。拆开之前，先猜猜是谁包的。' },
];

export const defaultMemories = [
  ...originalMemories,
  ...Array.from({ length: 19 }, (_, index) => ({
    image: originalMemories[index % originalMemories.length].image,
    title: `冬日留影 ${String(index + 7).padStart(2, '0')}`,
    description: '',
  })),
];
