import {
  Controller,
  Inject,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Req,
  Res,
  Param,
  HttpCode,
  UseGuards,
  UseFilters,
} from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ProjectService } from './project.service.mjs';
import { readJson, reject } from './request.mjs';
import { ApiErrors, SessionService, OriginGuard, AccountGuard, type Request } from './session.mjs';
@Controller('auth')
@UseFilters(ApiErrors)
@UseGuards(OriginGuard)
export class AuthController {
  constructor(@Inject(SessionService) private readonly session: SessionService) {}
  @Get('login') login(@Res() res: ServerResponse) {
    return this.session.auth.begin(res);
  }
  @Get('callback') async callback(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (!(await this.session.auth.complete(req, res, new URL(req.url ?? '/', this.session.origin))))
      reject(400, 'ログインを確認できませんでした。最初からお試しください。');
  }
  @Post('logout') @HttpCode(200) async logout(
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    await this.session.auth.logout(req, res);
    return {};
  }
}
@Controller('api')
@UseFilters(ApiErrors)
@UseGuards(OriginGuard, AccountGuard)
export class ProjectsController {
  constructor(@Inject(ProjectService) private readonly projects: ProjectService) {}
  @Get('workspace') async workspace(@Req() req: Request) {
    return this.projects.workspace(req.account);
  }
  @Post('process-templates') async saveTemplate(@Req() req: Request) {
    return this.projects.saveTemplate(req.account, await readJson(req, 4096));
  }
  @Post('projects') async create(@Req() req: Request) {
    return this.projects.create(req.account, await readJson(req));
  }
  @Delete('process-templates/:id') async deleteTemplate(@Req() req: Request, @Param('id') id: string) {
    return this.projects.deleteTemplate(req.account, id);
  }
  @Get('projects/:id') async getProject(@Req() req: Request, @Param('id') id: string) {
    return this.projects.getProject(req.account, id);
  }
  @Put('projects/:id') async update(@Req() req: Request, @Param('id') id: string) {
    return this.projects.update(req.account, id, await readJson(req));
  }
  @Get('projects/:id/sharing') async sharing(@Req() req: Request, @Param('id') id: string) {
    return this.projects.sharing(req.account, id);
  }
  @Post('projects/:id/invitations') async invite(@Req() req: Request, @Param('id') id: string) {
    return this.projects.invite(req.account, id, await readJson(req));
  }
  @Patch('projects/:id/members/:target') async changeRole(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('target') target: string,
  ) {
    return this.projects.changeRole(req.account, id, target, await readJson(req, 4096));
  }
  @Delete('projects/:id/members/:target') removeMembers(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('target') target: string,
  ) {
    return this.projects.remove(req.account, id, 'members', target);
  }
  @Delete('projects/:id/invitations/:target') removeInvitations(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('target') target: string,
  ) {
    return this.projects.remove(req.account, id, 'invitations', target);
  }
  @Post('invitations/:id/accept') @HttpCode(200) accept(@Req() req: Request, @Param('id') id: string) {
    return this.projects.acceptInvitation(id, req.account);
  }
}
