'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getPhaseProgress } from '@/lib/store';
import type { Project } from '@/lib/types';

export function OverallCompletionCard({ progress }: { progress: number }) {
  const radialData = [{ name: 'progress', value: progress, fill: 'hsl(var(--chart-1))' }];

  return (
    <Card className="lg:col-span-1">
      <CardHeader>
        <CardTitle className="text-sm">Overall Completion</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="relative mx-auto h-48">
          <ResponsiveContainer width="100%" height="100%">
            <RadialBarChart
              innerRadius="70%"
              outerRadius="100%"
              data={radialData}
              startAngle={90}
              endAngle={90 - 360}
            >
              <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
              <RadialBar
                dataKey="value"
                cornerRadius={10}
                background={{ fill: 'hsl(var(--muted))' }}
              />
            </RadialBarChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-bold">{progress}%</span>
            <span className="text-xs text-muted-foreground">complete</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function PhaseProgressCard({ project }: { project: Project }) {
  const phaseChartData = project.phases.map((phase, idx) => ({
    name: `P${idx + 1}`,
    label: phase.title,
    progress: getPhaseProgress(project, phase.id),
    tasks: project.tasks.filter((t) => t.phaseId === phase.id).length,
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Progress by Phase</CardTitle>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={phaseChartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis
              dataKey="name"
              stroke="hsl(var(--muted-foreground))"
              fontSize={12}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              stroke="hsl(var(--muted-foreground))"
              fontSize={12}
              tickLine={false}
              axisLine={false}
              domain={[0, 100]}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'hsl(var(--popover))',
                border: '1px solid hsl(var(--border))',
                borderRadius: '8px',
                fontSize: '12px',
              }}
              formatter={(value: number) => [`${value}%`, 'Progress']}
              labelFormatter={(label: string) => {
                const item = phaseChartData.find((d) => d.name === label);
                return item?.label || label;
              }}
            />
            <Bar dataKey="progress" fill="hsl(var(--chart-1))" radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>

        {/* Phase legend */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {project.phases.map((phase, idx) => {
            const progress = getPhaseProgress(project, phase.id);
            return (
              <div key={phase.id} className="flex items-center gap-2 text-xs">
                <span className="flex h-5 w-5 items-center justify-center rounded bg-primary/10 text-[10px] font-bold text-primary">
                  {idx + 1}
                </span>
                <span className="flex-1 truncate">{phase.title}</span>
                <span className="font-medium">{progress}%</span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
