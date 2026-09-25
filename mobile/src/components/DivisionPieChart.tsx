import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

export interface DivisionPieSegment {
  label: string;
  value: number;
  color: string;
}

interface DivisionPieChartProps {
  segments: DivisionPieSegment[];
}

const SIZE = 260;
const CENTER = SIZE / 2;
const RADIUS = 112;

export function DivisionPieChart({ segments }: DivisionPieChartProps) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  let angle = -90;

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`Income allocation pie chart. ${segments.map((segment) => `${segment.label} ${(segment.value / 100).toFixed(2)} percent`).join(', ')}`}
      style={styles.frame}
    >
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        {total <= 0 ? (
          <Circle cx={CENTER} cy={CENTER} r={RADIUS} fill="#E8EEF0" />
        ) : segments.map((segment) => {
          const value = Math.max(0, segment.value);
          if (!value) return null;
          const sweep = value / total * 360;
          const startAngle = angle;
          const endAngle = angle + sweep;
          angle = endAngle;
          if (sweep >= 359.999) {
            return <Circle key={segment.label} cx={CENTER} cy={CENTER} r={RADIUS} fill={segment.color} />;
          }
          return (
            <Path
              key={segment.label}
              d={sectorPath(CENTER, CENTER, RADIUS, startAngle, endAngle)}
              fill={segment.color}
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          );
        })}
      </Svg>
    </View>
  );
}

function sectorPath(cx: number, cy: number, radius: number, startAngle: number, endAngle: number): string {
  const start = polarPoint(cx, cy, radius, startAngle);
  const end = polarPoint(cx, cy, radius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

function polarPoint(cx: number, cy: number, radius: number, angle: number) {
  const radians = angle * Math.PI / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    minHeight: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
