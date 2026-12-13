'use client';


import dynamic from 'next/dynamic';
import { ProjectNotFound } from '@/components/project-not-found';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  TrendingUp,
  GitBranch,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { useStore } from '@/lib/store';

// Recharts is the heaviest dependency on this route. Loading the chart cards
// on demand lets the page shell and the numeric stats render immediately.
const OverallCompletionCard = dynamic(
  () => import('@/components/progress-charts').then((m) => m.OverallCompletionCard),
  {
    ssr: false,
    loading: () => (
      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle className="text-sm">Overall Completion</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mx-auto h-48 w-48 animate-pulse rounded-full bg-muted/40" />
        </CardContent>
      </Card>
    ),
  }
);

const PhaseProgressCard = dynamic(
  () => import('@/components/progress-charts').then((m) => m.PhaseProgressCard),
  {
    ssr: false,
    loading: () => (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Progress by Phase</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-[280px] animate-pulse rounded-lg bg-muted/40" />
        </CardContent>
      </Card>
    ),
  }
);

export default function ProgressPage({
  params,
}: {
  params: { id: string };
}) {
  const { id } = params;
  const project = useStore((s) => s.projects.find((p) => p.id === id));
  if (!project) return <ProjectNotFound />;

  const completedTasks = project.tasks.filter((t) => t.status === 'Completed').length;
  const inProgressTasks = project.tasks.filter((t) => t.status === 'In Progress').length;
  const notStartedTasks = project.tasks.filter((t) => t.status === 'Not Started').length;
  const blockedTasks = project.tasks.filter((t) => t.status === 'Blocked').length;
  const totalTasks = project.tasks.length;

  const recentCompleted = project.tasks
    .filter((t) => t.status === 'Completed')
    .reverse()
    .slice(0, 5);

  const statusDistribution = [
    { name: 'Completed', value: completedTasks, fill: 'hsl(var(--chart-2))' },
    { name: 'In Progress', value: inProgressTasks, fill: 'hsl(var(--chart-1))' },
    { name: 'Not Started', value: notStartedTasks, fill: 'hsl(var(--muted-foreground))' },
    { name: 'Blocked', value: blockedTasks, fill: 'hsl(var(--destructive))' },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-primary" />
        <h1 className="text-2xl font-bold tracking-tight">Progress Tracking</h1>
      </div>

      {/* Top stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Overall</p>
              <TrendingUp className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-3xl font-bold">{project.progress}%</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Completed</p>
              <CheckCircle2 className="h-4 w-4 text-chart-2" />
            </div>
            <p className="mt-2 text-3xl font-bold">{completedTasks}</p>
            <p className="text-xs text-muted-foreground">of {totalTasks} tasks</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">In Progress</p>
              <Clock className="h-4 w-4 text-chart-1" />
            </div>
            <p className="mt-2 text-3xl font-bold">{inProgressTasks}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Current Phase</p>
              <GitBranch className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2 truncate text-sm font-semibold">{project.currentPhase}</p>
          </CardContent>
        </Card>
      </div>

      {/* Overall radial + status distribution */}
      <div className="grid gap-4 lg:grid-cols-3">
        <OverallCompletionCard progress={project.progress} />

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm">Task Status Distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {statusDistribution.map((status) => {
                const pct = totalTasks > 0 ? Math.round((status.value / totalTasks) * 100) : 0;
                return (
                  <div key={status.name}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: status.fill }}
                        />
                        {status.name}
                      </span>
                      <span className="text-muted-foreground">
                        {status.value} ({pct}%)
                      </span>
                    </div>
                    <Progress value={pct} className="h-2" />
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Phase progress bar chart */}
      <PhaseProgressCard project={project} />

      {/* Recent completed tasks */}
      {recentCompleted.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Recently Completed Tasks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {recentCompleted.map((task) => {
                const phase = project.phases.find((p) => p.id === task.phaseId);
                return (
                  <div
                    key={task.id}
                    className="flex items-center gap-3 rounded-lg border border-border p-3"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-chart-2" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{task.title}</p>
                      {phase && (
                        <p className="text-xs text-muted-foreground">{phase.title}</p>
                      )}
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      {task.estimatedTime}
                    </Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
